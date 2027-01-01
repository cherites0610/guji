import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** 合併 class，後面的 Tailwind 樣式優先 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
