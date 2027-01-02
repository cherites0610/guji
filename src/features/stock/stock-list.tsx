import { api, type Security } from '@/api'
import { SidebarGroup, SidebarStock } from '@/components/sidebar'
import { useApi } from '@/lib/use-api'

type Status = '持有中' | '觀察中' | '已出清' | '其他'
const statuses: Status[] = ['持有中', '觀察中', '已出清', '其他']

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
    const stocks = data?.filter((stock) => stock.status === status) ?? []
    return (
      <SidebarGroup key={status} title={status} count={stocks.length}>
        {stocks.map(({ security }) => (
          <SidebarStock
            key={security.id}
            securityId={security.id}
            name={security.name}
            symbol={security.symbol}
            active={security.id === activeId}
          />
        ))}
      </SidebarGroup>
    )
  })
}

// 任務 13 改用 src/domain/portfolio 的狀態，並補上報酬率與距離目標價
async function loadStocks() {
  const [securities, transactions, watchEntries] = await Promise.all([
    api.listMySecurities(),
    api.listTransactions(),
    api.listWatchEntries(),
  ])
  function statusOf({ id }: Security): Status {
    const history = transactions.filter((item) => item.securityId === id)
    if (history.reduce((sum, item) => sum + item.sharesDelta, 0) > 0) return '持有中'
    if (watchEntries.some((item) => item.securityId === id && !item.endedDate)) return '觀察中'
    return history.length > 0 ? '已出清' : '其他'
  }
  return securities.map((security) => ({ security, status: statusOf(security) }))
}
