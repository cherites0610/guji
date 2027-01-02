import type { Decimal } from 'decimal.js'
import type { Transaction, TransactionType } from '@/api'
import { formatDate } from '@/lib/format'
import { Exact } from '../exact'

/** 除不盡時保留的小數位數。移出與剩餘的成本用同一個數字，加總後不會多出零頭 */
const COST_DIGITS = 20

/** 可直接傳入 `Transaction`；尚未存檔的交易 `id` 為 null，排在同日同類的最後 */
export interface LedgerEvent
  extends Pick<
    Transaction,
    | 'accountId'
    | 'securityId'
    | 'type'
    | 'eventDate'
    | 'sharesDelta'
    | 'amount'
    | 'fee'
    | 'tax'
    | 'nhiPremium'
  > {
  id: number | null
}

/** 一筆交易處理完的結果 */
export interface LedgerStep<E extends LedgerEvent = LedgerEvent> {
  event: E
  shares: number
  cost: Decimal
  /** 這筆交易的已實現損益，沒有則為 null */
  realized: Decimal | null
  /** 這筆交易扣除費用後的股利，沒有則為 null */
  dividend: Decimal | null
}

/** 一個帳戶中一檔股票的重播結果，金額都未進位 */
export interface Ledger<E extends LedgerEvent = LedgerEvent> {
  accountId: number
  securityId: number
  /** 依重播順序 */
  steps: LedgerStep<E>[]
  shares: number
  cost: Decimal
  /** 累計已實現損益 */
  realized: Decimal
  /** 累計股利 */
  dividends: Decimal
}

/** 交易不合理，不可存檔 */
export class LedgerError extends Error {
  override name = 'LedgerError'

  constructor(
    message: string,
    /** 造成問題的交易，不一定是剛修改的那一筆 */
    readonly event: LedgerEvent,
  ) {
    super(message)
  }
}

/**
 * 依帳戶與股票分組，從頭重播所有交易，規則見 docs/database.md。
 * 傳入的順序不影響結果；賣超等不合理的交易丟出 LedgerError
 */
export function replay<E extends LedgerEvent>(events: E[]): Ledger<E>[] {
  const groups = new Map<string, E[]>()
  for (const event of events) {
    const key = `${event.accountId}:${event.securityId}`
    const group = groups.get(key)
    if (group) group.push(event)
    else groups.set(key, [event])
  }
  return [...groups.values()].map(replayGroup)
}

/** 每股平均成本，沒有庫存則為 null */
export function averageCost({ shares, cost }: Pick<Ledger, 'shares' | 'cost'>): Decimal | null {
  return shares === 0 ? null : cost.div(shares)
}

function replayGroup<E extends LedgerEvent>(events: E[]): Ledger<E> {
  const sorted = events.toSorted(compareEvents)
  const [first] = sorted as [E]
  const ledger: Ledger<E> = {
    accountId: first.accountId,
    securityId: first.securityId,
    steps: [],
    shares: 0,
    cost: new Exact(0),
    realized: new Exact(0),
    dividends: new Exact(0),
  }
  for (const event of sorted) {
    if (event.type === 'opening' && event !== first) {
      throw new LedgerError('期初庫存必須早於其他交易', event)
    }
    const step = apply(event, ledger)
    ledger.steps.push(step)
    ledger.shares = step.shares
    ledger.cost = step.cost
    ledger.realized = ledger.realized.plus(step.realized ?? 0)
    ledger.dividends = ledger.dividends.plus(step.dividend ?? 0)
  }
  return ledger
}

function apply<E extends LedgerEvent>(
  event: E,
  before: Pick<Ledger, 'shares' | 'cost'>,
): LedgerStep<E> {
  if (before.shares === 0 && (event.type === 'split' || event.type === 'stock_dividend')) {
    const action = event.type === 'split' ? '分割' : '配股'
    throw new LedgerError(`${formatDate(event.eventDate)} ${action}時沒有庫存`, event)
  }
  const shares = before.shares + event.sharesDelta
  if (shares < 0) {
    const action = event.type === 'sell' ? '賣出' : '減少'
    throw new LedgerError(
      `${formatDate(event.eventDate)} ${action} ${-event.sharesDelta} 股時，庫存只有 ${before.shares} 股`,
      event,
    )
  }

  const step: LedgerStep<E> = { event, shares, cost: before.cost, realized: null, dividend: null }
  const amount = new Exact(event.amount)
  switch (event.type) {
    case 'opening':
      step.cost = before.cost.plus(amount)
      break
    case 'buy':
      step.cost = before.cost.plus(amount).plus(event.fee)
      break
    case 'sell':
      // 全部賣出時剩餘成本為 0，移出的就是全部成本
      step.cost = before.cost
        .times(shares)
        .div(before.shares)
        .toDecimalPlaces(COST_DIGITS)
      step.realized = amount
        .minus(event.fee)
        .minus(event.tax)
        .minus(before.cost.minus(step.cost))
      break
    case 'cash_dividend':
    case 'stock_dividend':
      step.dividend = amount.minus(event.fee).minus(event.nhiPremium)
      break
    case 'split':
    case 'capital_reduction': {
      const rest = before.cost.minus(amount)
      // 退還的現金超過成本，或已經沒有股數可以分攤成本
      if (rest.isNegative() || shares === 0) {
        step.cost = new Exact(0)
        step.realized = rest.negated()
      } else {
        step.cost = rest
      }
      break
    }
  }
  return step
}

/** 日期、同日順序、輸入順序，與 `Transaction.seq` 的規則相同 */
export function compareEvents(a: LedgerEvent, b: LedgerEvent) {
  if (a.eventDate !== b.eventDate) return a.eventDate < b.eventDate ? -1 : 1
  return order(a.type) - order(b.type) || (a.id ?? Infinity) - (b.id ?? Infinity) || 0
}

function order(type: TransactionType) {
  if (type === 'opening') return 0
  return type === 'buy' || type === 'sell' ? 2 : 1
}
