import { Decimal } from 'decimal.js'
import type { IsoDate } from '@/api'

interface FormatOptions {
  /** 小數位數，四捨五入；省略則保留原本的位數 */
  digits?: number
  /** 正數加上 `+` */
  signed?: boolean
}

/** 除不盡的尾數在此位數之後。先消除尾數，`0.4999…` 才會和 `0.5` 一樣進位 */
const RESIDUE_DIGITS = 10

/** 加上千分位與正負號，過程不經過浮點數。進位後為 0 時不帶正負號 */
export function formatDecimal(
  value: string | Decimal,
  { digits, signed = false }: FormatOptions = {},
): string {
  const exact = new Decimal(value)
  const text =
    digits === undefined
      ? exact.toFixed()
      : exact.toDecimalPlaces(Math.max(digits, RESIDUE_DIGITS)).toFixed(digits)
  const [integer = '', fraction] = text.replace('-', '').split('.')
  const grouped = integer.replace(/\B(?=(\d{3})+$)/g, ',')
  return signOf(text, signed) + grouped + (fraction === undefined ? '' : `.${fraction}`)
}

/** 比例轉為百分比，例如 `0.1115` 為 `11.15%` */
export function formatPercent(ratio: string | Decimal, options: FormatOptions = {}): string {
  return `${formatDecimal(new Decimal(ratio).times(100), { digits: 2, ...options })}%`
}

function signOf(text: string, signed: boolean) {
  if (!/[1-9]/.test(text)) return ''
  if (text.startsWith('-')) return '−'
  return signed ? '+' : ''
}

/** `2027-01-05` 為 `2027/1/05` */
export function formatDate(date: IsoDate): string {
  return `${date.slice(0, 4)}/${formatMonthDay(date)}`
}

/** `2027-01-05` 為 `1/05` */
export function formatMonthDay(date: IsoDate): string {
  return date.slice(5).replace(/^0/, '').replace('-', '/')
}
