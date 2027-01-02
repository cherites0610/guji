import type { Market, MarketStatus } from '@/api'
import { Button } from '@/components/ui/button'
import { formatDate } from '@/lib/format'
import { marketLabels } from '@/lib/labels'
import { SettingsRow, SettingsSection } from './settings-section'
import { useMarketUpdate } from './use-market-update'

const sources: Record<Market, string> = { TWSE: '臺灣證券交易所', TPEX: '證券櫃檯買賣中心' }

export function MarketSettings({ markets }: { markets: MarketStatus[] }) {
  const { isUpdating, error, update } = useMarketUpdate()
  return (
    <SettingsSection title="收盤價" error={error && `無法更新：${error}`}>
      {markets.map((status) => (
        <SettingsRow
          key={status.market}
          title={marketLabels[status.market]}
          description={sources[status.market]}
        >
          <Status {...status} />
        </SettingsRow>
      ))}
      <SettingsRow title="每次開啟股記時自動更新" description="失敗時沿用上次的價格">
        <Button variant="outline" disabled={isUpdating} onClick={update}>
          {isUpdating ? '更新中…' : '立即更新'}
        </Button>
      </SettingsRow>
    </SettingsSection>
  )
}

function Status({ dataDate, error }: MarketStatus) {
  const date = dataDate ? `截至 ${formatDate(dataDate)}` : '還沒有資料'
  if (!error) return date
  return (
    <div className="max-w-80 text-right">
      <p className="font-medium">{date}，這次更新失敗</p>
      <p className="text-label text-muted">{error}</p>
    </div>
  )
}
