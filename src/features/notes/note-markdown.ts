import { Bold } from '@tiptap/extension-bold'
import { Heading } from '@tiptap/extension-heading'
import { Paragraph } from '@tiptap/extension-paragraph'
import { MarkdownManager } from '@tiptap/markdown'
import type { JSONContent } from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
import { Tokenizer } from 'marked'

// 標準 Markdown 規定 ** 緊鄰標點時不一定算粗體，「但**拉高了。**剩下」會失效。
// 存檔時文字裡的 * 都已跳脫，所以這裡直接以成對的 ** 判定
const NoteBold = Bold.extend({
  markdownTokenizer: {
    name: 'strong',
    level: 'inline',
    start: '**',
    tokenize(src, _tokens, lexer) {
      const match = /^\*\*((?:\\[\s\S]|[^\\*])+)\*\*/.exec(src)
      if (!match) return undefined
      return { type: 'strong', raw: match[0], text: match[1], tokens: lexer.inlineTokens(match[1]!) }
    },
  },
})

/** 行首的符號會被當成標題、項目、編號或引用，存檔時加上跳脫 */
const escapeLineStart = (line: string) =>
  line
    .replace(/^(\s*)(#{1,6}|[-+])(?=\s|$)/, '$1\\$2')
    // 項目裡只有減號時，整行會被當成分隔線
    .replace(/^(\s*)(?=-[-\s]*$)/, '$1\\')
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2')
    .replace(/^(\s*)&gt;/, '$1\\>')
    // 看起來像標籤的文字會讓項目提早結束
    .replace(/^(\s*)&lt;(?=[a-z!/?])/i, '$1\\<')

const NoteParagraph = Paragraph.extend({
  renderMarkdown(node, helpers, context) {
    const isNested = context?.parentType !== undefined && context.parentType !== 'doc'
    const text = (this.parent?.(node, helpers, context) ?? '')
      .replace(/^[^\S\n]+$/gm, '')
      // 段落開頭、結尾的換行與空白沒有內容，留著會讓項目清單解析錯誤
      .replace(/^[ \t\n]+|\s+$/g, '')
      .replace(/[ \t]+\n/g, '\n')
      // 清單與引用內的空行會讓後面的文字跑到外面
      .replace(/\n{2,}/g, isNested ? '\n' : '\n\n')
    // 清單與引用內的空白段落要留記號，否則重新開啟時清單會散開
    if (!text && isNested) return '&nbsp;'
    return text.split('\n').map(escapeLineStart).join('\n')
  },
})

const NoteHeading = Heading.extend({
  // 從網頁貼上的各級標題都當成小標題
  parseHTML: () => [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level: 2 } })),
  renderMarkdown(node, helpers, context) {
    // 標題只能有一行
    const text = (this.parent?.(node, helpers, context) ?? '').replace(/\s*\n\s*/g, ' ')
    if (/^## *$/.test(text)) return ''
    // 結尾的 # 會被當成標題記號而消失
    return text.replace(/(#+)(\s*)$/, '\\$1$2')
  },
}).configure({ levels: [2] })

/** 關掉筆記用不到的語法，這些符號一律視為文字，才不會遺失 */
class NoteTokenizer extends Tokenizer {
  override autolink = () => undefined
  override code = () => undefined
  override codespan = () => undefined
  override def = () => undefined
  override del = () => undefined
  override emStrong = () => undefined
  override fences = () => undefined
  override hr = () => undefined
  override html = () => undefined
  override lheading = () => undefined
  override link = () => undefined
  override reflink = () => undefined
  override table = () => undefined
  override tag = () => undefined
  override url = () => undefined
}

/** 只保留工具列上的五種格式 */
export const extensions = [
  StarterKit.configure({
    heading: false,
    bold: false,
    paragraph: false,
    italic: false,
    strike: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: false,
    underline: false,
  }),
  NoteHeading,
  NoteBold,
  NoteParagraph,
]

const manager = new MarkdownManager({
  extensions,
  // 快速筆記以單一換行分行
  markedOptions: { tokenizer: new NoteTokenizer(), breaks: true },
})

/** 空白段落的記號在清單裡不會自動還原，讀取後統一處理 */
function restoreEmptyParagraphs(node: JSONContent): JSONContent {
  if (node.type === 'paragraph') {
    const text = node.content?.map((child) => child.text ?? '\n').join('') ?? ''
    return /^(&nbsp;| )+$/.test(text) ? { type: 'paragraph' } : node
  }
  return node.content ? { ...node, content: node.content.map(restoreEmptyParagraphs) } : node
}

const isEmptyBlock = ({ type, content = [] }: JSONContent) =>
  (type === 'paragraph' && content.length === 0) ||
  (type === 'heading' && !content.some((child) => child.text?.trim()))

/** 清單與引用內沒有文字的小標題無法原樣還原，改存成空白段落 */
function replaceEmptyHeadings(node: JSONContent): JSONContent {
  if (node.type === 'heading') return isEmptyBlock(node) ? { type: 'paragraph' } : node
  return node.content ? { ...node, content: node.content.map(replaceEmptyHeadings) } : node
}

/** 套件會跳脫所有可能的符號；關掉的語法不必跳脫，搜尋原文才找得到 */
function unescapeUnused(markdown: string) {
  return markdown
    .replace(/\\([\\`*_[\]~])/g, (escaped, symbol: string, index: number) => {
      if (symbol === '\\' || symbol === '*') return escaped
      // 項目開頭的 [ ] 與 [x] 會被當成待辦事項
      if (symbol === '[' && /^\\\[[ xX]\\\]/.test(markdown.slice(index))) return escaped
      // 連續三個會被當成程式碼區塊
      return /^\\([`~])(\\\1){2}/.test(markdown.slice(index, index + 6)) ? escaped : symbol
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;(?!#?\w+;)/g, '&')
}

/** 項目開頭的 [ ] 與 [x] 會被當成待辦事項而消失，讀取前加上跳脫 */
const taskItem = /^([\s>]*(?:(?:[-*+]|\d+[.)])[ \t]+)+)(?=\[[ xX]\])/gm

/** 筆記內容轉成編輯器的格式 */
export function parseNote(markdown: string) {
  const text = markdown.replace(taskItem, '$1\\')
  const content = restoreEmptyParagraphs(manager.parse(text))
  // 沒有段落時游標會變成全選，排版按鈕無法反映目前的格式
  return content.content?.length ? content : { ...content, content: [{ type: 'paragraph' }] }
}

/** 編輯器的內容轉成要儲存的 Markdown */
export function serializeNote(content: JSONContent) {
  const blocks = content.content ?? []
  // 最後的空白段落是編輯器為了方便輸入而留的；沒有文字的小標題也不存
  const last = blocks.findLastIndex((block) => !isEmptyBlock(block))
  const kept = blocks
    .slice(0, last + 1)
    .map((block) => (block.type === 'heading' ? block : replaceEmptyHeadings(block)))
  return unescapeUnused(manager.serialize({ ...content, content: kept }))
}
