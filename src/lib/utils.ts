import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// 自訂的字級要先登記，否則會被當成文字顏色而互相覆蓋
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['total', 'profit', 'title', 'dialog', 'note', 'body', 'label'],
      radius: ['page', 'card', 'section', 'item'],
    },
  },
})

/** 合併 class，後面的 Tailwind 樣式優先 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** 當作 `ref` 使用，出現時取得焦點 */
export function focus(element: HTMLElement | null) {
  element?.focus()
}
