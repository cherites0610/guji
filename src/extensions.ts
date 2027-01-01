import { Bold } from '@tiptap/extension-bold'
import { Heading } from '@tiptap/extension-heading'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Markdown, MarkdownManager } from '@tiptap/markdown'
import type { JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Tokenizer } from 'marked'

// 標準 Markdown 規定 ** 緊鄰標點時不一定算粗體，「但**拉高了。**剩下」會失效。
// 存檔時文字裡的 * 都已跳脫，所以這裡直接以成對的 ** 判定。
const NoteBold = Bold.extend({
  markdownTokenizer: {
    name: 'strong',
    level: 'inline',
    start: '**',
    tokenize(src, _tokens, lexer) {
      const match = /^\*\*((?:\\[\s\S]|[^\\*])+)\*\*/.exec(src)
      if (!match) return undefined
      return { type: 'strong', raw: match[0], text: match[1], tokens: lexer.inlineTokens(match[1]) }
    },
  },
})

// 行首的符號會被當成標題、項目或編號，存檔時加上跳脫
const escapeLineStart = (line: string) =>
  line.replace(/^(\s*)([-+#=|])/, '$1\\$2').replace(/^(\s*\d+)([.)])/, '$1\\$2')

const NoteParagraph = Paragraph.extend({
  renderMarkdown(node, helpers, context) {
    const text = (this.parent?.(node, helpers, context) ?? '')
      // 段落開頭、結尾的換行與空白沒有內容，留著會讓項目清單解析錯誤
      .replace(/^[ \t\n]+|\s+$/g, '')
    // 清單與引用內的空白段落要留記號，否則重新開啟時清單會散開
    if (!text.trim() && context.parentType && context.parentType !== 'doc') return '&nbsp;'
    return text.split('\n').map(escapeLineStart).join('\n')
  },
})

// 標題結尾的 # 會被當成標題記號而消失
const NoteHeading = Heading.extend({
  renderMarkdown(node, helpers, context) {
    const text = this.parent?.(node, helpers, context) ?? ''
    return text.replace(/(#+)(\s*)$/, '\\$1$2')
  },
}).configure({ levels: [2] })

// 關掉筆記用不到的語法，避免文字被改寫或遺失
class NoteTokenizer extends Tokenizer {
  url() { return undefined }
  code() { return undefined }
  table() { return undefined }
  def() { return undefined }
  lheading() { return undefined }
}

// 只保留草圖上的五種格式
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
  Markdown.configure({ markedOptions: { tokenizer: new NoteTokenizer() } }),
]

const manager = new MarkdownManager({ extensions, markedOptions: { tokenizer: new NoteTokenizer() } })

// 空白段落的記號在清單裡不會自動還原，讀取後統一處理
function restoreEmptyParagraphs(node: JSONContent): JSONContent {
  if (node.type === 'paragraph') {
    const text = node.content?.map((n) => n.text ?? '\n').join('') ?? ''
    return /^(&nbsp;|\u00a0)+$/.test(text) ? { type: 'paragraph' } : node
  }
  return node.content ? { ...node, content: node.content.map(restoreEmptyParagraphs) } : node
}

export const parseNote = (markdown: string) => restoreEmptyParagraphs(manager.parse(markdown))
export const serializeNote = (content: JSONContent) => manager.serialize(content)
