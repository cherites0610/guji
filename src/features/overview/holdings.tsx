import type { IsoDate } from '@/api'
import { ProfitLoss } from '@/components/profit-loss'
import { averageCost } from '@/domain/ledger'
import { formatNearDate, type StockListItem } from '@/features/stock/stock-data'
import { formatDecimal } from '@/lib/format'
import { toHref } from '@/router'

interface HoldingsProps {
  stocks: StockListItem[]
  /** 收盤價不是這天的股票會另外標示日期 */
  priceDate: IsoDate | null
}

export function Holdings({ stocks, priceDate }: HoldingsProps) {
  if (stocks.length === 0) return null
  return (
    <section className="-mx-1 mt-7">
      <h2 className="px-1 font-bold">持股</h2>
      {/* 金額很大時才會捲動；留白讓焦點框不被裁切 */}
      <div className="overflow-x-auto px-1">
        <table className="mt-1 w-full text-right">
          <thead className="text-label text-muted">
            <tr className="border-b border-line">
              {['股票', '股數', '均價', '收盤', '市值', '未實現損益'].map((title) => (
                <th
                  key={title}
                  scope="col"
                  className="py-1 pl-3 font-normal whitespace-nowrap first:pl-0 first:text-left"
                >
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {stocks.map((stock) => (
              <Row key={stock.security.id} stock={stock} priceDate={priceDate} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Row({ stock, priceDate }: { stock: StockListItem; priceDate: IsoDate | null }) {
  const { security, summary, price } = stock
  const { shares, marketValue, unrealized, unrealizedRatio } = summary
  const average = averageCost(summary)
  return (
    <tr className="relative *:py-2 *:pl-3 *:whitespace-nowrap *:first:pl-0">
      <th scope="row" className="text-left font-medium">
        <a
          href={toHref({ page: 'stock', securityId: security.id })}
          className="block min-w-20 whitespace-normal after:absolute after:inset-0"
        >
          {security.name}
        </a>
        <span className="block text-label font-normal text-muted">{security.symbol}</span>
      </th>
      <td>{formatDecimal(String(shares))}</td>
      <td>{average && formatDecimal(average, { digits: 2 })}</td>
      <td>
        {price ? formatDecimal(price.close) : '—'}
        {price && priceDate && price.date !== priceDate && (
          <span className="block text-label text-muted">
            {formatNearDate(price.date, priceDate)}
          </span>
        )}
      </td>
      <td>{marketValue ? formatDecimal(marketValue, { digits: 0 }) : '—'}</td>
      <td>
        {unrealized ? <ProfitLoss value={unrealized} className="block" /> : '—'}
        {unrealizedRatio && <ProfitLoss percent value={unrealizedRatio} className="text-label" />}
      </td>
    </tr>
  )
}
