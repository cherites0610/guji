import { ProfitLoss } from '@/components/profit-loss'
import { SidebarGroup, SidebarStock } from '@/components/sidebar'
import type { StockStatus } from '@/domain/portfolio'
import { useApi } from '@/lib/use-api'
import { describeDistance, loadStocks, type StockListItem } from './stock-data'

const statuses: StockStatus[] = ['持有中', '觀察中', '已出清', '其他']

/** 左側的股票清單。`activeId` 為目前開啟的股票 */
export function StockList({ activeId }: { activeId: number | null }) {
  const { data, error } = useApi('stock-list', loadStocks)
  if (error) {
    return (
      <p role="alert" className="mt-4 px-3 text-label">
        無法讀取股票清單：{error.message}
      </p>
    )
  }
  return statuses.map((status) => {
    const stocks = data?.filter((stock) => stock.summary.status === status) ?? []
    return (
      <SidebarGroup key={status} title={status} count={stocks.length}>
        {stocks.map((stock) => (
          <SidebarStock
            key={stock.security.id}
            securityId={stock.security.id}
            name={stock.security.name}
            symbol={stock.security.symbol}
            active={stock.security.id === activeId}
            detail={<Detail {...stock} />}
          />
        ))}
      </SidebarGroup>
    )
  })
}

function Detail({ summary, price, watch }: StockListItem) {
  if (summary.status === '持有中') {
    if (!price) return '無收盤價'
    return summary.unrealizedRatio && <ProfitLoss percent value={summary.unrealizedRatio} />
  }
  return summary.status === '觀察中' ? describeDistance(price, watch) : null
}
