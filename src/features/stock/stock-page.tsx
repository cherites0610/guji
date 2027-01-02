import { ErrorPage, Page } from '@/components/page'
import { useApi } from '@/lib/use-api'
import { QuickNote } from './quick-note'
import { StockCards } from './stock-cards'
import { loadStock } from './stock-data'
import { StockHeader } from './stock-header'
import { Timeline } from './timeline'

export function StockPage({ securityId }: { securityId: number }) {
  const { data: stock, error } = useApi(`stock-${securityId}`, () => loadStock(securityId))
  // 重新讀取失敗時保留畫面，以免輸入到一半的筆記不見
  if (error && !stock) return <ErrorPage title="無法顯示這檔股票" message={error.message} />
  if (!stock) return null
  return (
    <Page aside={<StockCards stock={stock} />}>
      {error && (
        <p role="alert" className="mb-4">
          無法更新畫面：{error.message}
        </p>
      )}
      <StockHeader stock={stock} />
      <QuickNote security={stock.security} today={stock.today} />
      <Timeline stock={stock} />
    </Page>
  )
}
