import { Decimal } from 'decimal.js'

/** 損益計算專用：位數足夠，加減乘都不會中途進位 */
export const Exact = Decimal.clone({ precision: 80 })
