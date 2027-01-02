/**
 * 時間軸上的筆記內容：第一個小標題之前的文字，去除 Markdown 符號；後面還有內容時以 `…` 結尾。
 * 以小標題開頭的筆記則取第一段
 */
export function summarizeNote(body: string): string {
  const [first = '', ...rest] = body.trim().split(/^(?=#{1,6} )/m)
  const withoutHeading = first.replace(/^#{1,6} .*\n?/, '').trim()
  const text = plainText(withoutHeading || first)
  return rest.length > 0 ? `${text} …` : text
}

/** 完整內容，去除 Markdown 符號 */
export function plainText(markdown: string) {
  return markdown
    .replace(/^(#{1,6}|>) /gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!<>~|])/g, '$1')
    // 清單內空白段落的記號，以及看起來像 HTML 代碼的文字
    .replace(/&(nbsp|amp);/g, (_, name) => (name === 'amp' ? '&' : ''))
    .trim()
}

/** 純文字輸入轉成筆記內容；行首的 `>` 是大於而不是引用 */
export function toMarkdown(text: string): string {
  return text.trim().replace(/^>/gm, '\\>')
}
