import { useSyncExternalStore } from 'react'
import type { TransactionType } from '@/api'

/** 可從任何畫面開啟的對話框，疊在目前頁面上 */
export type AppDialog =
  /** 有 transactionId 為修改，否則為新增 */
  | {
      name: 'transaction'
      transactionId?: number
      securityId?: number
      transactionType?: TransactionType
    }
  /** 有 watchEntryId 為編輯，否則為加入 */
  | { name: 'watch'; watchEntryId?: number; securityId?: number }
  /** 有 securityId 為修改，否則為手動新增 */
  | { name: 'security'; securityId?: number }

let current: AppDialog | null = null
const listeners = new Set<() => void>()

function set(dialog: AppDialog | null) {
  current = dialog
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function openDialog(dialog: AppDialog) {
  set(dialog)
}

export function closeDialog() {
  set(null)
}

export function useAppDialog() {
  return useSyncExternalStore(subscribe, () => current)
}
