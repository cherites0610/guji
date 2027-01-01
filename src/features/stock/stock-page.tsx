import { api } from '@/api'
import { ErrorPage, PlaceholderPage } from '@/components/page'
import { useApi } from '@/lib/use-api'

export function StockPage({ securityId }: { securityId: number }) {
  const { data, error } = useApi(`security-${securityId}`, () => api.getSecurity(securityId))
  if (error) return <ErrorPage title="無法顯示這檔股票" message={error.message} />
  return data && <PlaceholderPage title={`${data.name} ${data.symbol}`} />
}
