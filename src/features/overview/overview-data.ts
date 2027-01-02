import { api, type IsoDate } from '@/api'
import { daysBetween, summarizePortfolio } from '@/domain/portfolio'
import { loadStocks, type StockListItem } from '@/features/stock/stock-data'

const RECENT_NOTES = 3
/** 提前幾天列入「該檢視了」 */
const REVIEW_DAYS = 30

export type Overview = Awaited<ReturnType<typeof loadOverview>>

export async function loadOverview() {
  const [{ today }, stocks, notes] = await Promise.all([
    api.getAppInfo(),
    loadStocks(),
    api.listNotes(),
  ])
  const holdings = stocks.filter((stock) => stock.summary.status === '持有中')
  const dates = holdings.flatMap(({ price }) => price?.date ?? [])
  return {
    today,
    holdings,
    watching: stocks.filter((stock) => stock.summary.status === '觀察中'),
    reviews: reviewsOf(stocks, today),
    total: summarizePortfolio(stocks.map((stock) => stock.summary)),
    /** 沒有持股也視為有，總市值就是 0 */
    hasPrice: holdings.length === 0 || dates.length > 0,
    /** 持股中最新的收盤價日期 */
    priceDate: dates.toSorted().at(-1) ?? null,
    notes: notes.slice(0, RECENT_NOTES),
    nameOf: new Map(stocks.map(({ security }) => [security.id, security.name])),
  }
}

/** 已過期與即將到期的觀察，由早到晚 */
function reviewsOf(stocks: StockListItem[], today: IsoDate) {
  return stocks
    .flatMap(({ security, watch }) => {
      if (!watch?.nextReviewDate) return []
      const { nextReviewDate: date, reason } = watch
      return [{ security, reason, date, daysLeft: daysBetween(today, date) }]
    })
    .filter(({ daysLeft }) => daysLeft <= REVIEW_DAYS)
    .toSorted((a, b) => a.daysLeft - b.daysLeft)
}
