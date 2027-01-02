import { Editor, type JSONContent } from '@tiptap/react'
import { expect, it } from 'vitest'
import { plainText, toMarkdown } from '@/features/stock/note-text'
import { extensions, parseNote, serializeNote } from './note-markdown'

const t = (text: string, bold = false): JSONContent =>
  bold ? { type: 'text', text, marks: [{ type: 'bold' }] } : { type: 'text', text }
const p = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }
const h = (...content: JSONContent[]): JSONContent => ({
  type: 'heading',
  attrs: { level: 2 },
  content,
})
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content })
const ul = (...content: JSONContent[]): JSONContent => ({ type: 'bulletList', content })
const ol = (...content: JSONContent[]): JSONContent => ({
  type: 'orderedList',
  attrs: { start: 1, type: null },
  content,
})
const quote = (...content: JSONContent[]): JSONContent => ({ type: 'blockquote', content })
const br: JSONContent = { type: 'hardBreak' }
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

const make = (content: JSONContent | string) => new Editor({ extensions, content })

const cases: [string, JSONContent[]][] = [
  ['段落', [p(t('成長動能還在。')), p(t('下次再看。'))]],
  ['小標題', [h(t('這次聽到的重點')), p(t('內文'))]],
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
  ['標題內粗體', [h(t('看'), t('營收', true))]],
  ['標題結尾的井號', [h(t('程式語言 C#'))]],
  ['引用內的項目', [quote(ul(li(p(t('甲'))), li(p(t('乙')))))]],
  ['項目內換行', [ul(li(p(t('第一行'), br, t('第二行'))), li(p(t('下一項'))))]],
  ['項目文字像待辦事項', [ul(li(p(t('[x] 已完成'))), li(p(t('[ ] 未完成'))))]],
  ['項目之間的空白段落', [ul(li(p(t('甲'))), li(p()), li(p(t('乙'))))]],
]

it.each(cases)('重新開啟後不變：%s', (_name, content) => {
  const first = make(doc(...content))
  const markdown = serializeNote(first.getJSON())
  const second = make(parseNote(markdown))
  expect(second.getJSON(), JSON.stringify(markdown)).toEqual(first.getJSON())
  expect(serializeNote(second.getJSON())).toBe(markdown)
})

it('粗體結尾的空白會移到粗體外，文字不變', () => {
  expect(serializeNote(doc(p(t('重點 ', true), t('其他'))))).toBe('**重點** 其他')
})

it('沒有文字的小標題不儲存', () => {
  expect(serializeNote(doc(p(t('內文')), h(br), h()))).toBe('內文')
})

it.each([
  ['引用開頭', quote(h(), p(t('內文'))), quote(p(), p(t('內文')))],
  ['引用內只有小標題', quote(h()), quote(p())],
  ['引用內只有空格', quote(p(t('內文')), h(t(' ')), p(t('下'))), quote(p(t('內文')), p(), p(t('下')))],
  ['項目第二段', ul(li(p(t('甲')), h()), li(p(t('乙')))), ul(li(p(t('甲')), p()), li(p(t('乙'))))],
  ['項目內只有空格', ul(li(p(t('甲')), h(t(' ')))), ul(li(p(t('甲')), p()))],
  ['項目內只有換行', ul(li(p(t('甲')), h(br, br))), ul(li(p(t('甲')), p()))],
])('清單與引用內沒有文字的小標題存成空白段落：%s', (_name, content, expected) => {
  // 編輯器輸出的空白小標題沒有 content 欄位，因此要經過編輯器
  const markdown = serializeNote(make(doc(content)).getJSON())
  const reopened = make(parseNote(markdown)).getJSON()
  expect(reopened, JSON.stringify(markdown)).toEqual(make(doc(expected)).getJSON())
  expect(serializeNote(reopened)).toBe(markdown)
})

it('快速筆記的項目像待辦事項時，記號不會消失', () => {
  const text = '- [x] 看財報\n- [ ] 看營收\n\n> - [X] 引用'
  expect(parseNote(text)).toEqual(
    doc(ul(li(p(t('[x] 看財報'))), li(p(t('[ ] 看營收')))), quote(ul(li(p(t('[X] 引用')))))),
  )
})

it('空白筆記可以直接套用格式', () => {
  const editor = make(parseNote(''))
  editor.commands.toggleHeading({ level: 2 })
  expect(editor.isActive('heading')).toBe(true)
  editor.destroy()
})

it('不存最後的空白段落', () => {
  expect(serializeNote(doc(p(t('內文')), p(), p()))).toBe('內文')
  expect(serializeNote(doc(p()))).toBe('')
})

it.each(['S&P 500', '本益比 <15 且 >10', 'file_name', '[2330] ~10% `a`', '#半導體', '-3.5%', '3.5%'])(
  '不跳脫一般文字，才能搜尋：%s',
  (text) => {
    expect(serializeNote(doc(p(t(text))))).toBe(text)
  },
)

it.each([
  '第一行\n第二行\n\n另一段',
  '<b>不是標籤</b> 與 <div>',
  '`代碼`、~~刪除~~、*斜體*、__底線__',
  '[文字](網址) 與 ![圖](網址)',
  '---',
  '> 600 就賣',
  'S&P 500',
  'https://example.com/a_b',
])('快速筆記的純文字在編輯器開啟後不變：%j', (text) => {
  const editor = make(parseNote(toMarkdown(text)))
  expect(editor.getText({ blockSeparator: '\n\n' })).toBe(text)
  expect(plainText(serializeNote(editor.getJSON()))).toBe(text)
})

it('貼上網頁內容時只保留支援的格式', () => {
  const editor = make(
    '<h1>標題</h1><p><a href="https://example.com">連結</a>、<em>斜體</em>、' +
      '<b>粗體</b><img src="x.png"></p><table><tr><td>表格</td></tr></table>' +
      '<h4>小節</h4><ul><li>項目</li></ul><script>alert(1)</script>',
  )
  expect(serializeNote(editor.getJSON())).toBe(
    '## 標題\n\n連結、斜體、**粗體**\n\n表格\n\n## 小節\n\n- 項目',
  )
})

/** 多餘的空白與縮排會被整理，只比較看得到的文字 */
const visible = (editor: Editor) => editor.getText({ blockSeparator: '' }).replace(/\s/g, '')

// 隨機組合：存檔再開啟後文字不可遺失
it('隨機內容的文字不遺失', () => {
  let seed = 20270102
  const random = (size: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % size
  }
  const atoms =
    '台積電|營收|。|，|「|」|（|）|%|2330|1.|- |# |> |*|**|_|`|```|~~~|[a]|(b)|[x]: y|&amp;|<b>|\\|!| |    |　|+|=|===|https://a.b/c_d|a@b.com|📈|---|www.a.com|&|<|[x] |<!--|</b>'.split(
      '|',
    )
  atoms.push('|')
  const text = () =>
    Array.from({ length: 1 + random(6) }, () => atoms[random(atoms.length)]).join('')
  const para = () =>
    p(
      ...Array.from({ length: 1 + random(3) }, () =>
        random(5) === 0 ? br : t(text(), random(2) === 0),
      ),
    )
  const block = (): JSONContent => {
    switch (random(6)) {
      case 0:
        return ul(li(para()), li(para(), ol(li(para()))))
      case 1:
        return ol(li(para()), li(para()))
      case 2:
        return quote(para(), para())
      case 3:
        return h(t(`標題${text()}`))
      default:
        return para()
    }
  }
  for (let round = 0; round < 300; round += 1) {
    const first = make(doc(...Array.from({ length: 1 + random(3) }, block)))
    const markdown = serializeNote(first.getJSON())
    const second = make(parseNote(markdown))
    expect(visible(second), JSON.stringify(markdown)).toBe(visible(first))
    first.destroy()
    second.destroy()
  }
}, 60_000)
