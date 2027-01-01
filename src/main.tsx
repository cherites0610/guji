import { invoke } from '@tauri-apps/api/core'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { extensions, parseNote, serializeNote } from './extensions'
import './style.css'

const checks = [
  '用注音連續打一段話，選字時文字不跳動、不重複',
  '選字途中按 Enter 只確認文字，不會多換一行',
  '選字途中按 Backspace、方向鍵正常',
  '在「項目」「編號」裡打中文並按 Enter，會新增下一項',
  '選取文字按粗體，包含「」、（）、。、% 的文字也試一次',
  '打全形標點與表情符號（Win + .）',
  '按「儲存」再按「重新載入」，畫面完全不變',
  '關掉程式再打開，內容還在',
]

function App() {
  const [markdown, setMarkdown] = useState('')
  const [message, setMessage] = useState('')
  const editor = useEditor({
    extensions,
    onCreate: ({ editor }) => void load(editor),
    onUpdate: ({ editor }) => setMarkdown(serializeNote(editor.getJSON())),
  })
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading: editor.isActive('heading'), bold: editor.isActive('bold'), bullet: editor.isActive('bulletList'),
      ordered: editor.isActive('orderedList'), quote: editor.isActive('blockquote'),
    }),
  })

  async function load(target = editor) {
    try {
      const body = await invoke<string>('load_note')
      target.commands.setContent(parseNote(body))
      setMarkdown(body)
      setMessage('已載入')
    } catch (error) { setMessage(`載入失敗：${error}`) }
  }
  async function save() {
    try {
      await invoke('save_note', { body: serializeNote(editor.getJSON()) })
      setMessage('已儲存')
    } catch (error) { setMessage(`儲存失敗：${error}`) }
  }
  const tool = (label: string, on: boolean, run: () => void) => (
    <button className={on ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>
  )
  const chain = () => editor.chain().focus()

  return (
    <main>
      <section>
        <div className="bar">
          {tool('小標題', active.heading, () => chain().toggleHeading({ level: 2 }).run())}
          {tool('粗體', active.bold, () => chain().toggleBold().run())}
          {tool('項目', active.bullet, () => chain().toggleBulletList().run())}
          {tool('編號', active.ordered, () => chain().toggleOrderedList().run())}
          {tool('引用', active.quote, () => chain().toggleBlockquote().run())}
          <span>{message}</span>
          <button onClick={() => void load()}>重新載入</button>
          <button onClick={() => void save()}>儲存</button>
        </div>
        <EditorContent editor={editor} />
      </section>
      <aside>
        <h3>試用清單</h3>
        {checks.map((text) => <label key={text}><input type="checkbox" />{text}</label>)}
        <h3>實際存檔內容</h3>
        <pre>{markdown}</pre>
      </aside>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
