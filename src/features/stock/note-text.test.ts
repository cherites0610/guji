import { expect, it } from 'vitest'
import { summarizeNote } from './note-text'

it.each([
  ['一般文字\n\n第二段', '一般文字\n\n第二段'],
  ['成長，但**預期也高**。\n\n## 重點\n\n- 需求', '成長，但預期也高。 …'],
  ['## 重點\n\n- 需求\n> 引用', '- 需求\n引用'],
  ['## 只有標題', '只有標題'],
  ['## 空的\n\n## 第二段\n\n內容', '空的 …'],
  ['股價 2\\*3，#不是標題', '股價 2*3，#不是標題'],
  ['', ''],
])('%j 顯示為 %j', (body, expected) => {
  expect(summarizeNote(body)).toBe(expected)
})
