import { type Editor, EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { List, ListOrdered } from 'lucide-react'
import { Toolbar } from 'radix-ui'
import type { ReactNode } from 'react'
import { extensions, parseNote, serializeNote } from './note-markdown'

const contentClass = [
  'min-h-[50vh] pb-10 text-note break-words outline-none',
  '[&>*+*]:mt-3 [&_blockquote>*+*]:mt-3',
  '[&_h2]:mt-6! [&_h2]:text-[18px] [&_h2]:leading-relaxed [&_h2]:font-bold [&_h2:first-child]:mt-0!',
  '[&_ul]:list-disc [&_ul]:pl-7 [&_ol]:list-decimal [&_ol]:pl-7 [&_li]:my-1 [&_li]:marker:text-muted',
  '[&_blockquote]:border-l-3 [&_blockquote]:border-line [&_blockquote]:pl-4 [&_blockquote]:text-muted',
].join(' ')

/** 只在一開始讀取 `body`，之後以編輯器的內容為準 */
export function useNoteEditor(body: string, onChange: (body: string) => void) {
  return useEditor({
    extensions,
    content: parseNote(body),
    // 只用按鈕排版，輸入「- 」或「1. 」時維持原樣
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': '內文',
        'aria-multiline': 'true',
        class: contentClass,
      },
    },
    onUpdate: ({ editor }) => onChange(serializeNote(editor.getJSON())),
  })
}

export function NoteBody({ editor }: { editor: Editor }) {
  const isEmpty = useEditorState({
    editor,
    // 空白的項目或小標題不算，提示文字才不會和項目符號重疊
    selector: ({ editor: { state } }) =>
      state.doc.firstChild?.type.name === 'paragraph' && state.doc.content.size === 2,
  })
  return (
    <div className="relative mt-3">
      {isEmpty && (
        <p aria-hidden className="pointer-events-none absolute text-note text-muted">
          寫下你的想法
        </p>
      )}
      <EditorContent editor={editor} />
    </div>
  )
}

/** 排版按鈕，游標所在的格式會亮起 */
export function NoteToolbar({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      heading: current.isActive('heading'),
      // 項目與編號裡不能放小標題與引用
      canHeading: current.can().toggleHeading({ level: 2 }),
      bold: current.isActive('bold'),
      bullet: current.isActive('bulletList'),
      ordered: current.isActive('orderedList'),
      quote: current.isActive('blockquote'),
      canQuote: current.can().toggleBlockquote(),
    }),
  })
  const chain = () => editor.chain().focus()
  return (
    <Toolbar.Root
      aria-label="排版"
      className="-ml-1.5 flex w-fit items-center gap-0.5 rounded-full bg-subtle p-1"
    >
      <Tool
        isActive={active.heading}
        isDisabled={!active.canHeading}
        onClick={() => chain().toggleHeading({ level: 2 }).run()}
      >
        小標題
      </Tool>
      <Tool isActive={active.bold} onClick={() => chain().toggleBold().run()}>
        粗體
      </Tool>
      <Toolbar.Separator className="mx-1.5 h-4.5 w-px bg-line" />
      <Tool isActive={active.bullet} onClick={() => chain().toggleBulletList().run()}>
        <List aria-hidden className="size-4" />
        項目
      </Tool>
      <Tool isActive={active.ordered} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered aria-hidden className="size-4" />
        編號
      </Tool>
      <Tool
        isActive={active.quote}
        isDisabled={!active.canQuote}
        onClick={() => chain().toggleBlockquote().run()}
      >
        引用
      </Tool>
    </Toolbar.Root>
  )
}

interface ToolProps {
  isActive: boolean
  isDisabled?: boolean
  onClick: () => void
  children: ReactNode
}

function Tool({ isActive, isDisabled, onClick, children }: ToolProps) {
  return (
    <Toolbar.Button
      aria-pressed={isActive}
      disabled={isDisabled}
      // 焦點留在內文，選取的文字才不會取消
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="flex h-8 items-center gap-2 rounded-full px-3.5 not-disabled:hover:bg-selected/50 disabled:opacity-40 aria-pressed:bg-selected aria-pressed:font-bold"
    >
      {children}
    </Toolbar.Button>
  )
}
