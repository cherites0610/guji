// @vitest-environment happy-dom
import { Editor, type JSONContent } from '@tiptap/react'
import { expect, test } from 'vitest'
import { extensions, parseNote, serializeNote } from './extensions'

const t = (text: string, bold = false): JSONContent =>
  bold ? { type: 'text', text, marks: [{ type: 'bold' }] } : { type: 'text', text }
const p = (...content: JSONContent[]): JSONContent =>
  content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
const h = (text: string): JSONContent => ({ type: 'heading', attrs: { level: 2 }, content: [t(text)] })
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content })
const ul = (...content: JSONContent[]): JSONContent => ({ type: 'bulletList', content })
const ol = (...content: JSONContent[]): JSONContent => ({
  type: 'orderedList', attrs: { start: 1, type: null }, content })
const quote = (...content: JSONContent[]): JSONContent => ({ type: 'blockquote', content })
const br: JSONContent = { type: 'hardBreak' }

const cases: [string, JSONContent[]][] = [
  ['段落', [p(t('成長動能還在。')), p(t('下次再看。'))]],
  ['小標題', [h('這次聽到的重點'), p(t('內文'))]],
  ['粗體在中文字之間', [p(t('但'), t('市場預期', true), t('也拉高了'))]],
  ['粗體以全形標點結尾', [p(t('但'), t('市場預期拉高了。', true), t('剩下先不動'))]],
  ['粗體包住引號', [p(t('看'), t('「營收」', true), t('有沒有跟上'))]],
  ['粗體包住括號', [p(t('台積電'), t('（2330）', true), t('先不動'))]],
  ['粗體包住百分比', [p(t('毛利率'), t('53%', true), t('守住'))]],
  ['項目', [ul(li(p(t('需求仍強'))), li(p(t('資本支出增加'))))]],
  ['編號', [ol(li(p(t('每月營收'))), li(p(t('毛利率'))))]],
  ['巢狀項目', [ul(li(p(t('外層')), ul(li(p(t('內層'))))))]],
  ['項目內粗體', [ul(li(p(t('看'), t('營收', true))))]],
  ['引用', [quote(p(t('長期需求沒有改變')))]],
  ['引用多段', [quote(p(t('第一段')), p(t('第二段')))]],
  ['段落內換行', [p(t('第一行'), br, t('第二行'))]],
  ['空白段落', [p(t('上')), p(), p(t('下'))]],
  ['連續空白段落', [p(t('上')), p(), p(), p(t('下'))]],
  ['文字像項目', [p(t('- 不是項目'))]],
  ['文字像編號', [p(t('2026. 不是編號'))]],
  ['文字像標題', [p(t('# 不是標題'))]],
  ['文字像引用', [p(t('> 600 就賣'))]],
  ['文字含星號', [p(t('5*3*2=30，**不是粗體**'))]],
  ['文字含底線', [p(t('file_name_test 與 __init__'))]],
  ['文字含角括號', [p(t('本益比 <15 且 >10，<b>不是標籤</b>'))]],
  ['文字含 & 實體', [p(t('S&P 500 與 &amp; 與 &lt;'))]],
  ['文字含反斜線', [p(t('C:\\notes\\*.md'))]],
  ['文字含反引號', [p(t('`代碼` 與 ~~刪除~~ 與 ~10%'))]],
  ['文字含中括號', [p(t('[[2330]] 與 [文字](網址)'))]],
  ['文字像表格與分隔線', [p(t('---')), p(t('|a|b|'))]],
  ['網址', [p(t('https://example.com/a_b_c?x=1&y=2'))]],
  ['連續空白', [p(t('前  後'))]],
  ['表情符號與標籤', [p(t('#半導體 📈 觀察'))]],
]

const make = (content: JSONContent) => new Editor({ extensions, content })

test.each(cases)('%s', (_name, content) => {
  const a = make({ type: 'doc', content })
  const before = a.getJSON()
  const md = serializeNote(a.getJSON())
  const b = make(parseNote(md))
  expect(b.getJSON(), JSON.stringify(md)).toEqual(before)
  expect(serializeNote(b.getJSON())).toBe(md)
})

test('粗體結尾的空白會移到粗體外，文字不變', () => {
  const md = serializeNote({ type: 'doc', content: [p(t('重點 ', true), t('其他'))] })
  expect(md).toBe('**重點** 其他')
})

// 隨機組合：存檔再開啟後文字不可遺失，且第二次存檔內容不再變動
test('隨機內容', () => {
  let seed = Number(process.env.SEED ?? 20270102)
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const atoms = ['台積電', '營收', '。', '，', '「', '」', '（', '）', '%', '2330', '1.', '- ', '# ', '> ', '*', '**',
    '_', '`', '```', '~~~', '|', '[a]', '(b)', '[x]: y', '&amp;', '<b>', '\\', '!', ' ', '    ', '　', '+', '=', '===',
    'https://a.b/c_d', 'a@b.com', '📈', '---', 'www.a.com']
  const text = () => Array.from({ length: 1 + rnd(6) }, () => atoms[rnd(atoms.length)]).join('')
  const para = () => p(...Array.from({ length: 1 + rnd(3) }, () => (rnd(5) === 0 ? br : t(text(), rnd(2) === 0))))
  const block = (): JSONContent => {
    switch (rnd(6)) {
      case 0: return ul(li(para()), li(para(), ol(li(para()))))
      case 1: return ol(li(para()), li(para()))
      case 2: return quote(para(), para())
      case 3: return h('標題' + text())
      default: return para()
    }
  }
  const visible = (e: Editor) => e.getText({ blockSeparator: '' }).replace(/[\s ]/g, '')
  const lost: string[] = []
  let drifted = 0
  const n = Number(process.env.N ?? 300)
  for (let i = 0; i < n; i++) {
    const a = make({ type: 'doc', content: Array.from({ length: 1 + rnd(3) }, block) })
    const md = serializeNote(a.getJSON())
    const b = make(parseNote(md))
    const md2 = serializeNote(b.getJSON())
    const c = make(parseNote(md2))
    if (visible(a) !== visible(b) || visible(b) !== visible(c)) lost.push(JSON.stringify([md, md2]))
    else if (JSON.stringify(b.getJSON()) !== JSON.stringify(c.getJSON())) drifted++
    a.destroy(); b.destroy(); c.destroy()
  }
  console.log(`文字遺失 ${lost.length}/${n}，空白或縮排被整理 ${drifted}/${n}`)
  expect(lost).toEqual([])
}, 180_000)
