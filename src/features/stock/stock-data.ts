import { api, type IsoDate, type LatestPrice, type WatchEntry } from '@/api'
import { compare, daysBetween, type StockSummary, summarizeStock } from '@/domain/portfolio'
import { formatDate, formatMonthDay, formatPercent } from '@/lib/format'
import { marketLabels } from '@/lib/labels'

/** 個股頁的所有資料 */
export type Stock = Awaited<ReturnType<typeof loadStock>>

export async function loadStock(securityId: number) {
  const [info, security, transactions, notes, watchEntries, [price = null]] = await Promise.all([
    api.getAppInfo(),
    api.getSecurity(securityId),
    api.listTransactions(securityId),
    api.listNotes({ securityId }),
    api.listWatchEntries(securityId),
    api.listLatestPrices([securityId]),
  ])
  return {
    today: info.today,
    security,
    notes,
    watchEntries,
    watch: activeWatch(watchEntries),
    price,
    summary: summarizeStock(transactions, watchEntries, price),
  }
}

/** 一檔股票的摘要，用於清單與總覽 */
export type StockListItem = Awaited<ReturnType<typeof loadStocks>>[number]

/** 左側清單的資料，包含所有「我的股票」 */
export async function loadStocks() {
  const [securities, transactions, watchEntries] = await Promise.all([
    api.listMySecurities(),
    api.listTransactions(),
    api.listWatchEntries(),
  ])
  const prices = await api.listLatestPrices(securities.map((security) => security.id))
  const transactionsOf = groupBySecurity(transactions)
  const watchEntriesOf = groupBySecurity(watchEntries)
  const pricesOf = groupBySecurity(prices)
  return securities.map((security) => {
    const entries = watchEntriesOf.get(security.id) ?? []
    const [price = null] = pricesOf.get(security.id) ?? []
    return {
      security,
      watch: activeWatch(entries),
      price,
      summary: summarizeStock(transactionsOf.get(security.id) ?? [], entries, price),
    }
  })
}

function groupBySecurity<T extends { securityId: number }>(rows: T[]) {
  const groups = new Map<number, T[]>()
  for (const row of rows) {
    const group = groups.get(row.securityId)
    if (group) group.push(row)
    else groups.set(row.securityId, [row])
  }
  return groups
}

function activeWatch(entries: WatchEntry[]) {
  return entries.find((entry) => entry.endedDate === null) ?? null
}

/** 收盤價到目標價的漲跌，沒有收盤價或目標價則為 null */
export function targetDistance(price: LatestPrice | null, watch: WatchEntry | null) {
  if (!price || !watch?.targetPrice) return null
  const { amount, ratio } = compare(price.close, watch.targetPrice)
  return ratio && { amount, ratio, reached: isReached(price.close, watch) }
}

/** 例如「距目標 4.2%」，沒有收盤價或目標價則為 null */
export function describeDistance(price: LatestPrice | null, watch: WatchEntry | null) {
  const distance = targetDistance(price, watch)
  if (!distance) return null
  return distance.reached
    ? '已到價'
    : `距目標 ${formatPercent(distance.ratio.abs(), { digits: 1 })}`
}

/** 從加入時的股價判斷在等上漲或下跌；不知道加入時的股價則只有剛好相等才算到價 */
function isReached(close: string, { priceAtAdd, targetPrice }: WatchEntry) {
  if (!targetPrice) return false
  const remaining = compare(close, targetPrice).amount
  if (!priceAtAdd || remaining.isZero()) return remaining.isZero()
  const expected = compare(priceAtAdd, targetPrice).amount
  return !expected.isZero() && expected.isNegative() !== remaining.isNegative()
}

/** 股票名稱下方的說明，例如「上市，持有中，第一次買進至今 266 天」 */
export function describeStock({ security, summary, watch, today }: Stock): string {
  const parts = [marketLabels[security.market]]
  if (summary.status !== '其他') parts.push(summary.status)
  const duration = describeDuration(summary, watch, today)
  if (duration) parts.push(duration)
  return parts.join('，')
}

function describeDuration(
  { status, periods }: StockSummary,
  watch: WatchEntry | null,
  today: IsoDate,
) {
  const period = periods.at(-1)
  if (status === '觀察中' && watch) return `已觀察 ${daysBetween(watch.addedDate, today)} 天`
  if (status === '持有中' && period) {
    const start = period.steps[0]?.event.type === 'opening' ? '期初庫存' : '第一次買進'
    return `${start}至今 ${daysBetween(period.from, today)} 天`
  }
  if (status === '已出清' && period?.to) return `持有 ${daysBetween(period.from, period.to)} 天`
  return null
}

/** 與 `reference` 不同年時才顯示年份 */
export function formatNearDate(date: IsoDate, reference: IsoDate): string {
  return date.slice(0, 4) === reference.slice(0, 4) ? formatMonthDay(date) : formatDate(date)
}
