import { validationError } from '../errors'
import type {
  AccountInput,
  ManualPriceInput,
  NoteInput,
  SecurityUpdate,
  TransactionInput,
  TransactionType,
  WatchInput,
} from '../types'

const DECIMAL = /^(0|[1-9]\d*)(\.\d+)?$/

function decimal(value: string, field: string) {
  if (!DECIMAL.test(value)) throw validationError('invalid', '請輸入數字，且不可為負數', field)
}

/** 大於 0 */
function positive(value: string, field: string) {
  decimal(value, field)
  if (/^[0.]+$/.test(value)) throw validationError('invalid', '必須大於 0', field)
}

function date(value: string, field: string) {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN
  // 2 月 30 日之類的日期會被自動進位，轉回來比對才能擋下
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw validationError('invalid', '日期不正確', field)
  }
}

function optional(
  check: (value: string, field: string) => void,
  value: string | null,
  field: string,
) {
  if (value !== null) check(value, field)
}

export function required(value: string, field: string) {
  if (value.trim() === '') throw validationError('invalid', '此欄位必填', field)
}

export function checkAccount(input: AccountInput) {
  decimal(input.feeRate, 'feeRate')
  decimal(input.feeDiscount, 'feeDiscount')
  decimal(input.minFee, 'minFee')
  decimal(input.minFeeOdd, 'minFeeOdd')
}

export function checkSecurity(input: SecurityUpdate) {
  required(input.name, 'name')
}

/** 與資料表的 CHECK 相同 */
const sharesRule: Record<TransactionType, (shares: number) => boolean> = {
  opening: (shares) => shares > 0,
  buy: (shares) => shares > 0,
  sell: (shares) => shares < 0,
  cash_dividend: (shares) => shares === 0,
  stock_dividend: (shares) => shares >= 0,
  split: (shares) => shares !== 0,
  capital_reduction: (shares) => shares < 0,
}

export function checkTransaction(input: TransactionInput) {
  const isTrade = input.type === 'buy' || input.type === 'sell'
  date(input.eventDate, 'eventDate')
  if (!Number.isSafeInteger(input.sharesDelta) || !sharesRule[input.type](input.sharesDelta)) {
    throw validationError('invalid', '股數不正確', 'sharesDelta')
  }
  if (isTrade !== (input.price !== null)) {
    throw validationError('invalid', '只有買賣需要填寫單價', 'price')
  }
  optional(decimal, input.price, 'price')
  decimal(input.amount, 'amount')
  decimal(input.fee, 'fee')
  decimal(input.tax, 'tax')
  decimal(input.nhiPremium, 'nhiPremium')
  optional(decimal, input.perShare, 'perShare')
  optional(date, input.payDate, 'payDate')
  if (!isTrade && input.reason) {
    throw validationError('invalid', '只有買賣可以填寫理由', 'reason')
  }
}

export function checkPrice(input: ManualPriceInput) {
  date(input.date, 'date')
  positive(input.close, 'close')
}

export function checkNote(input: NoteInput) {
  date(input.noteDate, 'noteDate')
  input.tags.forEach((tag) => required(tag, 'tags'))
}

export function checkWatch(input: WatchInput) {
  date(input.addedDate, 'addedDate')
  optional(positive, input.priceAtAdd, 'priceAtAdd')
  optional(positive, input.targetPrice, 'targetPrice')
  optional(date, input.nextReviewDate, 'nextReviewDate')
}

export function checkEndDate(addedDate: string, endedDate: string) {
  date(endedDate, 'endedDate')
  if (endedDate < addedDate) throw validationError('invalid', '不可早於加入日', 'endedDate')
}
