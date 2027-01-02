import type { Decimal } from 'decimal.js'
import type { DecimalString, IsoDate } from '@/api'
import { Exact } from '../exact'

export interface Change {
  /** 上漲為正，下跌為負 */
  amount: Decimal
  /** 相對於 `from` 的比例，`from` 為 0 時無法計算 */
  ratio: Decimal | null
}

/** 由 `from` 到 `to` 的漲跌。距離目標價以收盤價為 `from`、目標價為 `to` */
export function compare(from: DecimalString, to: DecimalString): Change {
  const amount = new Exact(to).minus(from)
  return { amount, ratio: ratioOf(amount, new Exact(from)) }
}

export function ratioOf(part: Decimal, whole: Decimal): Decimal | null {
  return whole.isZero() ? null : part.div(whole)
}

/** 相差天數，`to` 較早時為負。檢視日已過期即為負數 */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  // 只有日期的字串以 UTC 解析，不受時區與日光節約時間影響
  return (Date.parse(to) - Date.parse(from)) / 86_400_000
}
