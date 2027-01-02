import type { Decimal } from 'decimal.js'
import type {
  Account,
  DecimalString,
  Note,
  Security,
  Transaction,
  TransactionInput,
  TransactionType,
} from '@/api'
import { Exact } from '@/domain/exact'
import { estimateTrade } from '@/domain/fees'
import {
  averageCost,
  compareEvents,
  type LedgerEvent,
  LedgerError,
  type LedgerStep,
  replay,
} from '@/domain/ledger'
import { buyReasons, summarizeStock } from '@/domain/portfolio'
import { plainText, toMarkdown } from '@/features/stock/note-text'

/** 表單內容，數字保留輸入時的文字 */
export interface FormValues {
  type: TransactionType
  eventDate: string
  /** 成交、配發或期初的股數 */
  shares: string
  /** 分割或減資後的股數 */
  sharesAfter: string
  price: string
  /** 總成本、股利總額、折發或退還的現金。以下三項為 null 時使用試算的數字 */
  amount: string | null
  /** 手續費或匯費 */
  fee: string | null
  tax: string | null
  nhiPremium: string
  perShare: string
  payDate: string
  /** 買進理由與賣出檢討分開保留，切換類型時不會混在一起 */
  reasons: { buy: string; sell: string }
}

export type FieldName = Exclude<keyof FormValues, 'type' | 'reasons'> | 'securityId'

export interface FormContext {
  account: Account
  security: Security | null
  /** 所有股票的交易，包含正在修改的這筆 */
  transactions: Transaction[]
  /** 正在修改的交易，新增則為 null */
  editing: Transaction | null
}

/** 一個帳戶中一檔股票目前的狀況 */
export interface Holding {
  shares: number
  average: Decimal | null
  realized: Decimal
  dividends: Decimal
}

/** 交易不合理的原因 */
export interface Problem {
  message: string
  /** 顯示在哪個欄位下方，null 代表問題不在這筆交易 */
  field: FieldName | null
  /** 造成衝突的另一筆交易 */
  conflictId: number | null
}

export interface Analysis {
  /** 這筆交易之前的庫存 */
  sharesBefore: number
  /** 試算的數字，還無法計算時為空字串 */
  estimate: { amount: string; fee: string; tax: string }
  /** 格式不正確的欄位，按下儲存才顯示 */
  errors: Partial<Record<FieldName, string>>
  problem: Problem | null
  /** 可以儲存的內容，不含理由；欄位不完整則為 null */
  input: TransactionInput | null
  /** 沒有這筆交易時的狀況，無法計算則為 null */
  original: Holding | null
  /** 記錄之後的狀況 */
  after: Holding | null
  step: LedgerStep | null
}

export const isTrade = (type: TransactionType) => type === 'buy' || type === 'sell'
export const isReorganization = (type: TransactionType) =>
  type === 'split' || type === 'capital_reduction'

const zero: Holding = {
  shares: 0,
  average: null,
  realized: new Exact(0),
  dividends: new Exact(0),
}

/** 依目前的輸入試算費用，並重播所有交易得出記錄後的結果 */
export function analyze(values: FormValues, context: FormContext): Analysis {
  const { account, security, transactions, editing } = context
  const { type, eventDate } = values
  const others = transactions.filter(
    (row) =>
      row.id !== editing?.id && row.securityId === security?.id && row.accountId === account.id,
  )
  const position = { id: editing?.id ?? null, type, eventDate } as LedgerEvent
  let sharesBefore = 0
  let problem: Problem | null = null
  try {
    sharesBefore = replay(others.filter((row) => isBefore(row, position)))[0]?.shares ?? 0
  } catch (error) {
    // 例如把分割改到後面的賣出之後，那筆賣出就會賣超
    problem = toProblem(error, position)
  }

  const estimate = estimateFees(values, context, sharesBefore)
  const { errors, fields } = parse(values, estimate, sharesBefore)
  if (!security) errors.securityId = '請選擇股票'
  const result: Analysis = {
    sharesBefore,
    estimate,
    errors,
    problem,
    input: null,
    original: holdingOf(others),
    after: null,
    step: null,
  }
  if (problem || !security || Object.keys(errors).length > 0) return result

  result.input = { ...fields, accountId: account.id, securityId: security.id }
  const draft: LedgerEvent = { ...result.input, id: editing?.id ?? null }
  try {
    const [ledger] = replay([...others, draft])
    if (ledger) {
      result.after = toHolding(ledger)
      result.step = ledger.steps.find((step) => step.event === draft) ?? null
    }
    // 換成另一檔股票時，原本那檔會少一筆交易
    if (editing && editing.securityId !== security.id) {
      replay(without(transactions, editing))
    }
  } catch (error) {
    result.problem = toProblem(error, draft)
  }
  return result
}

/** 是否算進這筆交易之前的庫存 */
function isBefore(row: LedgerEvent, position: LedgerEvent) {
  // 同一天除權又除息時，兩者都以前一天的股數計算，與輸入順序無關
  if (position.type.endsWith('dividend') && row.eventDate === position.eventDate) {
    return row.type === 'opening'
  }
  return compareEvents(row, position) < 0
}

/** 刪除前後的狀況；刪除後會賣超時只有 `problem` */
export function analyzeRemoval(transactions: Transaction[], target: Transaction) {
  const rest = without(transactions, target)
  const before = holdingOf([...rest, target])
  try {
    return { before, after: toHolding(replay(rest)[0]), problem: null }
  } catch (error) {
    return { before, after: null, problem: toProblem(error, target) }
  }
}

/** 同帳戶、同一檔股票的其他交易 */
function without(transactions: Transaction[], target: Transaction) {
  return transactions.filter(
    (row) =>
      row.id !== target.id &&
      row.securityId === target.securityId &&
      row.accountId === target.accountId,
  )
}

function toProblem(error: unknown, draft: LedgerEvent): Problem {
  if (!(error instanceof LedgerError)) throw error
  const { message, event } = error
  if (event !== draft) return { message, field: null, conflictId: event.id }
  let field: FieldName = 'shares'
  if (draft.type === 'opening') field = 'eventDate'
  else if (isReorganization(draft.type)) field = 'sharesAfter'
  return { message, field, conflictId: null }
}

function holdingOf(events: LedgerEvent[]): Holding | null {
  try {
    return toHolding(replay(events)[0])
  } catch (error) {
    // 修改中的交易拿掉後，後面的賣出可能不成立
    if (error instanceof LedgerError) return null
    throw error
  }
}

function toHolding(ledger: ReturnType<typeof replay>[number] | undefined): Holding {
  if (!ledger) return zero
  const { shares, realized, dividends } = ledger
  return { shares, average: averageCost(ledger), realized, dividends }
}

function estimateFees(
  { type, eventDate, price, shares, perShare }: FormValues,
  { account, security }: FormContext,
  sharesBefore: number,
): Analysis['estimate'] {
  const blank = { amount: '', fee: '', tax: '' }
  if (type === 'buy' || type === 'sell') {
    const [exactPrice, count] = [parseDecimal(price), parseShares(shares)]
    if (!security || exactPrice === null || !count) return blank
    return estimateTrade(
      {
        side: type,
        securityType: security.type,
        date: eventDate,
        price: exactPrice,
        shares: count,
      },
      account,
    )
  }
  const none = { amount: '', fee: '0', tax: '0' }
  if (type === 'opening') return none
  if (type !== 'cash_dividend') return { ...none, amount: '0' }
  const dividend = parseDecimal(perShare)
  if (dividend === null || sharesBefore === 0) return none
  return { ...none, amount: new Exact(dividend).times(sharesBefore).floor().toFixed() }
}

type Fields = Omit<TransactionInput, 'accountId' | 'securityId' | 'reason'>

function parse(values: FormValues, estimate: Analysis['estimate'], sharesBefore: number) {
  const { type } = values
  const errors: Analysis['errors'] = {}

  function decimal(name: FieldName, text: string, isRequired = true): DecimalString {
    const value = parseDecimal(text)
    if (value !== null) return value
    if (isRequired || text.trim() !== '') errors[name] = '請輸入數字'
    return '0'
  }
  function count(name: FieldName, text: string): number {
    const value = parseShares(text)
    if (value === null) errors[name] = '請輸入整數股數'
    return value ?? 0
  }
  function positive(name: FieldName, value: number | DecimalString) {
    if (!errors[name] && Number(value) === 0) errors[name] = '必須大於 0'
  }

  // 只輸入年份後兩碼時，日期欄會視為西元 26 年
  if (values.eventDate < '1900') errors.eventDate = '日期不正確'
  const fields: Fields = {
    type,
    eventDate: values.eventDate,
    sharesDelta: 0,
    price: null,
    amount: '0',
    fee: '0',
    tax: '0',
    nhiPremium: '0',
    perShare: null,
    payDate: null,
  }
  const amount = values.amount ?? estimate.amount
  switch (type) {
    case 'buy':
    case 'sell': {
      const shares = count('shares', values.shares)
      const price = decimal('price', values.price)
      positive('shares', shares)
      positive('price', price)
      fields.sharesDelta = type === 'buy' ? shares : -shares
      fields.price = price
      // 單價或股數有誤時還沒有試算結果，不必再指出費用沒有填
      const isReady = estimate.amount !== ''
      if (isReady || values.fee !== null) {
        fields.fee = decimal('fee', values.fee ?? estimate.fee)
      }
      if (type === 'sell' && (isReady || values.tax !== null)) {
        fields.tax = decimal('tax', values.tax ?? estimate.tax)
      }
      if (isReady) fields.amount = estimate.amount
      break
    }
    case 'opening':
      fields.sharesDelta = count('shares', values.shares)
      positive('shares', fields.sharesDelta)
      fields.amount = decimal('amount', amount)
      break
    case 'cash_dividend':
      fields.amount = decimal('amount', amount)
      positive('amount', fields.amount)
      break
    case 'stock_dividend':
      fields.sharesDelta = count('shares', values.shares)
      fields.amount = decimal('amount', amount)
      // 配不到一股時只有折發的現金
      if (Number(fields.amount) === 0) positive('shares', fields.sharesDelta)
      break
    case 'split':
    case 'capital_reduction': {
      const after = count('sharesAfter', values.sharesAfter)
      fields.sharesDelta = after - sharesBefore
      fields.amount = decimal('amount', amount)
      if (!errors.sharesAfter && sharesBefore > 0) {
        if (type === 'capital_reduction' && after >= sharesBefore) {
          errors.sharesAfter = '必須少於減資前的股數'
        } else if (after === sharesBefore) {
          errors.sharesAfter = '必須和分割前的股數不同'
        }
      }
      if (!errors.sharesAfter && sharesBefore === 0) errors.sharesAfter = '這天之前沒有庫存'
      break
    }
  }
  if (type === 'cash_dividend' || type === 'stock_dividend') {
    fields.fee = decimal('fee', values.fee ?? estimate.fee)
    fields.nhiPremium = decimal('nhiPremium', values.nhiPremium)
    const perShare = decimal('perShare', values.perShare, false)
    fields.perShare = values.perShare.trim() === '' ? null : perShare
    fields.payDate = values.payDate || null
    if (values.payDate && values.payDate < '1900') errors.payDate = '日期不正確'
  }
  return { errors, fields }
}

/** 接受全形數字與千分位，不是數字則為 null */
export function parseDecimal(text: string): DecimalString | null {
  const value = text.normalize('NFKC').replaceAll(/[,\s]/g, '')
  return /^(\d+\.?\d*|\.\d+)$/.test(value) ? new Exact(value).toFixed() : null
}

/** 不是整數則為 null */
export function parseShares(text: string): number | null {
  const value = parseDecimal(text)
  if (value === null || value.includes('.')) return null
  const shares = Number(value)
  return Number.isSafeInteger(shares) ? shares : null
}

export function newValues(type: TransactionType, eventDate: string): FormValues {
  return {
    type,
    eventDate,
    shares: '',
    sharesAfter: '',
    price: '',
    amount: null,
    fee: null,
    tax: null,
    nhiPremium: '0',
    perShare: '',
    payDate: '',
    reasons: { buy: '', sell: '' },
  }
}

/** 已記錄的交易轉成表單內容。費用與試算相同時視為沒有手動修改 */
export function toValues(
  transaction: Transaction,
  reasons: FormValues['reasons'],
  context: FormContext,
): FormValues {
  const { type, sharesDelta, price, perShare, payDate } = transaction
  const values: FormValues = {
    ...newValues(type, transaction.eventDate),
    shares: isReorganization(type) ? '' : String(Math.abs(sharesDelta)),
    price: price ?? '',
    nhiPremium: transaction.nhiPremium,
    perShare: perShare ?? '',
    payDate: payDate ?? '',
    reasons,
  }
  const { estimate, sharesBefore } = analyze(values, context)
  if (isReorganization(type)) values.sharesAfter = String(sharesBefore + sharesDelta)
  const changed = (name: 'amount' | 'fee' | 'tax') => {
    const recorded = transaction[name]
    return estimate[name] !== '' && new Exact(estimate[name]).equals(recorded) ? null : recorded
  }
  return {
    ...values,
    amount: isTrade(type) ? null : changed('amount'),
    fee: changed('fee'),
    tax: changed('tax'),
  }
}

/** 切換類型。試算的數字意義不同，因此不沿用手動修改的部分；切回原本的類型則還原 */
export function changeType(
  values: FormValues,
  type: TransactionType,
  initial: FormValues,
): FormValues {
  const { amount, fee, tax } =
    type === initial.type ? initial : { amount: null, fee: null, tax: null }
  return { ...values, type, amount, fee, tax }
}

/** 一筆交易記錄的理由與檢討，轉成純文字 */
export function reasonsOf(transactionId: number, notes: Note[]): FormValues['reasons'] {
  const textOf = (type: Note['type']) => {
    const note = notes
      .filter((item) => item.transactionId === transactionId && item.type === type)
      .toSorted((a, b) => a.id - b.id)[0]
    return note ? plainText(note.body) : ''
  }
  return { buy: textOf('buy_reason'), sell: textOf('sell_review') }
}

/** 理由在筆記畫面加上了粗體等格式，改成純文字會不見 */
export function hasFormat(transactionId: number, notes: Note[]) {
  return notes.some(
    ({ transactionId: id, type, body }) =>
      id === transactionId &&
      (type === 'buy_reason' || type === 'sell_review') &&
      toMarkdown(plainText(body)) !== body.trim(),
  )
}

/** 要寫入的理由，沒有改過則為 undefined，才不會弄丟在筆記畫面加上的格式 */
export function changedReason({ type, reasons }: FormValues, initial: FormValues) {
  if (type !== 'buy' && type !== 'sell') return undefined
  const text = reasons[type]
  return text.trim() === initial.reasons[type].trim() ? undefined : toMarkdown(text)
}

/** 賣出前持有期間的買進理由，由舊到新 */
export function reasonsBeforeSale(
  { eventDate }: FormValues,
  { security, account, transactions, editing }: FormContext,
  sharesBefore: number,
  notes: Note[],
): Note[] {
  if (!security || sharesBefore === 0) return []
  const others = transactions.filter(
    (row) => row.id !== editing?.id && row.securityId === security.id,
  )
  // 還沒填股數就能顯示，因此先當作賣出 0 股
  const sale: LedgerEvent = {
    id: editing?.id ?? null,
    accountId: account.id,
    securityId: security.id,
    type: 'sell',
    eventDate,
    sharesDelta: 0,
    amount: '0',
    fee: '0',
    tax: '0',
    nhiPremium: '0',
  }
  try {
    const summary = summarizeStock<LedgerEvent>([...others, sale], [], null)
    const mine = notes.filter((note) => note.securityId === security.id)
    return buyReasons(summary, mine, sale)
  } catch (error) {
    if (error instanceof LedgerError) return []
    throw error
  }
}

function total(rows: Transaction[]) {
  return rows.reduce((sum, row) => sum + row.sharesDelta, 0)
}

/** 這筆賣出是否讓所有帳戶的庫存歸零 */
export function isSoldOut(input: TransactionInput, { transactions, editing }: FormContext) {
  const rows = transactions.filter((row) => row.securityId === input.securityId)
  const wasSoldOut = editing?.type === 'sell' && total(rows) === 0
  const after = total(rows.filter((row) => row.id !== editing?.id)) + input.sharesDelta
  return input.type === 'sell' && after === 0 && !wasSoldOut
}
