import { Decimal } from 'decimal.js'
import type { DecimalString } from '@/api'

/** 折扣換成習慣的說法，`"0.6"` 為 6 折的 `"6"` */
export function toDiscount(feeDiscount: DecimalString): string {
  return new Decimal(feeDiscount).times(10).toFixed()
}
