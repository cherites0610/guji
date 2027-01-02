import type { Decimal } from 'decimal.js'
import type { IsoDate, LatestPrice, Transaction, WatchEntry } from '@/api'
import { Exact } from '../exact'
import { compareEvents, replay, type LedgerEvent, type LedgerStep } from '../ledger'
import { ratioOf } from './change'

export type StockStatus = '持有中' | '觀察中' | '已出清' | '其他'

/** 所有帳戶合計的股數由 0 變為正數，到再次歸 0 為止 */
export interface HoldingPeriod<E extends LedgerEvent = LedgerEvent> {
  from: IsoDate
  /** 仍持有則為 null */
  to: IsoDate | null
  /** 期間內的交易，依重播順序 */
  steps: LedgerStep<E>[]
}

/** 一檔股票所有帳戶的合計，金額都未進位 */
export interface StockSummary<E extends LedgerEvent = LedgerEvent> {
  status: StockStatus
  shares: number
  cost: Decimal
  realized: Decimal
  /** 已實現損益相對於已移出的成本，成本為 0 則為 null */
  realizedRatio: Decimal | null
  dividends: Decimal
  /** 以下四項在持有中但沒有收盤價時為 null，不可當成 0 */
  marketValue: Decimal | null
  unrealized: Decimal | null
  unrealizedRatio: Decimal | null
  /** 含息總損益 */
  total: Decimal | null
  /** 每筆交易的結果，依重播順序。股數與成本是該帳戶的，不是合計 */
  steps: LedgerStep<E>[]
  periods: HoldingPeriod<E>[]
}

export interface PortfolioSummary {
  /** 包含沒有收盤價的股票 */
  cost: Decimal
  realized: Decimal
  dividends: Decimal
  /** 以下四項不含沒有收盤價的股票 */
  marketValue: Decimal
  unrealized: Decimal
  unrealizedRatio: Decimal | null
  /** 含息總損益。沒有收盤價的股票仍計入已實現損益與股利 */
  total: Decimal
  /** 持有中但沒有收盤價的股票數，大於 0 時畫面必須標示 */
  unpriced: number
}

/** 彙總一檔股票，傳入的交易與觀察都必須屬於這檔股票 */
export function summarizeStock<E extends LedgerEvent = Transaction>(
  transactions: E[],
  watchEntries: WatchEntry[],
  price: Pick<LatestPrice, 'close'> | null,
): StockSummary<E> {
  const ledgers = replay(transactions)
  const steps = ledgers
    .flatMap((ledger) => ledger.steps)
    .toSorted((a, b) => compareEvents(a.event, b.event))
  const shares = ledgers.reduce((total, ledger) => total + ledger.shares, 0)
  const cost = sum(ledgers.map((ledger) => ledger.cost))
  const realized = sum(ledgers.map((ledger) => ledger.realized))
  const dividends = sum(ledgers.map((ledger) => ledger.dividends))
  const soldCost = sum(
    ledgers.flatMap((ledger) =>
      ledger.steps.map((step, index) =>
        step.realized ? (ledger.steps[index - 1]?.cost.minus(step.cost) ?? null) : null,
      ),
    ),
  )

  let marketValue: Decimal | null = null
  if (shares === 0) marketValue = new Exact(0)
  else if (price) marketValue = new Exact(price.close).times(shares)
  const unrealized = marketValue?.minus(cost) ?? null

  return {
    status: statusOf(shares, transactions, watchEntries),
    shares,
    cost,
    realized,
    realizedRatio: ratioOf(realized, soldCost),
    dividends,
    marketValue,
    unrealized,
    unrealizedRatio: unrealized && ratioOf(unrealized, cost),
    total: unrealized?.plus(realized).plus(dividends) ?? null,
    steps,
    periods: periodsOf(steps),
  }
}

/** 各股合計 */
export function summarizePortfolio(stocks: StockSummary[]): PortfolioSummary {
  const priced = stocks.filter((stock) => stock.marketValue !== null)
  const realized = sum(stocks.map((stock) => stock.realized))
  const dividends = sum(stocks.map((stock) => stock.dividends))
  const unrealized = sum(priced.map((stock) => stock.unrealized))
  return {
    cost: sum(stocks.map((stock) => stock.cost)),
    realized,
    dividends,
    marketValue: sum(priced.map((stock) => stock.marketValue)),
    unrealized,
    unrealizedRatio: ratioOf(unrealized, sum(priced.map((stock) => stock.cost))),
    total: unrealized.plus(realized).plus(dividends),
    unpriced: stocks.length - priced.length,
  }
}

function sum(values: (Decimal | null)[]): Decimal {
  return values.reduce<Decimal>((total, value) => total.plus(value ?? 0), new Exact(0))
}

function statusOf(
  shares: number,
  transactions: LedgerEvent[],
  watchEntries: WatchEntry[],
): StockStatus {
  if (shares > 0) return '持有中'
  if (watchEntries.some((entry) => entry.endedDate === null)) return '觀察中'
  return transactions.length > 0 ? '已出清' : '其他'
}

function periodsOf<E extends LedgerEvent>(steps: LedgerStep<E>[]): HoldingPeriod<E>[] {
  const periods: HoldingPeriod<E>[] = []
  let current: HoldingPeriod<E> | null = null
  let shares = 0
  for (const step of steps) {
    const { eventDate, sharesDelta } = step.event
    if (current === null) {
      // 出清之後才登記的股利不屬於任何期間
      if (sharesDelta <= 0) continue
      current = { from: eventDate, to: null, steps: [] }
      periods.push(current)
    }
    current.steps.push(step)
    shares += sharesDelta
    if (shares === 0) {
      current.to = eventDate
      current = null
    }
  }
  return periods
}
