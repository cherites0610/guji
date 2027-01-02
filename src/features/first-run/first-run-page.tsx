import { api, type MarketStatus } from '@/api'
import { Page } from '@/components/page'
import { Button } from '@/components/ui/button'
import { type AppDialog, openDialog } from '@/dialogs'
import { toDiscount } from '@/features/settings/discount'
import { useMarketUpdate } from '@/features/settings/use-market-update'
import { marketLabels } from '@/lib/labels'
import { useApi } from '@/lib/use-api'
import { toHref } from '@/router'

const entries: { title: string; description: string; dialog: AppDialog }[] = [
  {
    title: '我已經有持股',
    description: '填入目前的股數與成本，不必補齊舊交易',
    dialog: { name: 'transaction', transactionType: 'opening' },
  },
  {
    title: '記一筆買進',
    description: '從最近的一筆交易開始',
    dialog: { name: 'transaction', transactionType: 'buy' },
  },
  {
    title: '觀察一檔股票',
    description: '還沒買，先記下想買的理由',
    dialog: { name: 'watch' },
  },
]

/** 沒有任何股票時，取代總覽 */
export function FirstRunPage() {
  const accounts = useApi('first-run-accounts', () => api.listAccounts())
  const markets = useApi('first-run-markets', () => api.getMarketStatus())
  const discount = accounts.data?.[0] && toDiscount(accounts.data[0].feeDiscount)
  return (
    <Page>
      <div className="mx-auto max-w-168 pt-20">
        <h1 className="text-title font-bold">從第一檔股票開始</h1>
        <p className="mt-1 text-note">
          股記把交易、想法和觀察放在同一條時間軸上。資料只存在這台電腦。
        </p>
        {markets.data && <MissingStocks markets={markets.data} />}
        <ul className="mt-6 grid grid-cols-3 gap-2.5">
          {entries.map(({ title, description, dialog }) => (
            <li key={title}>
              <button
                type="button"
                onClick={() => openDialog(dialog)}
                className="h-full w-full rounded-section bg-subtle px-4.5 py-4 text-left align-top hover:bg-selected"
              >
                <span className="block font-medium">{title}</span>
                <span className="block text-label text-muted">{description}</span>
              </button>
            </li>
          ))}
        </ul>
        {discount !== undefined && (
          <p className="mt-6 text-muted">
            手續費目前以{discount === '10' ? '沒有折扣' : ` ${discount} 折`}試算。
            <a
              href={toHref({ page: 'settings' })}
              className="text-label underline underline-offset-4 hover:text-ink"
            >
              設定你的折扣
            </a>
          </p>
        )}
      </div>
    </Page>
  )
}

/** 股票清單要從網路下載，沒有清單時搜尋不到任何股票 */
function MissingStocks({ markets }: { markets: MarketStatus[] }) {
  const { isUpdating, error, update } = useMarketUpdate()
  const missing = markets.filter((status) => status.dataDate === null)
  if (missing.length === 0) return null
  const names = missing.map(({ market }) => marketLabels[market]).join('、')
  const searchable = missing.length < markets.length ? names : ''
  const reasons = new Set([...missing.map((status) => status.error), error].filter(Boolean))
  const hasFailed = reasons.size > 0
  return (
    <section
      aria-label="股票清單"
      className="mt-6 flex items-center justify-between gap-6 rounded-section border border-line px-4.5 py-4"
    >
      <div role={hasFailed ? 'alert' : undefined} className="min-w-0">
        <p className="font-medium">還沒有{names}股票清單，暫時搜尋不到{searchable}股票</p>
        {[...reasons].map((reason) => (
          <p key={reason} className="text-label text-muted">
            {reason}
          </p>
        ))}
        <p className="text-label text-muted">
          {hasFailed ? '請確認網路連線後再試一次' : '清單要從網路下載'}，也可以先手動新增股票。
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button variant="outline" onClick={() => openDialog({ name: 'security' })}>
          手動新增股票
        </Button>
        <Button disabled={isUpdating} onClick={update}>
          {isUpdating ? '下載中…' : hasFailed ? '重試' : '下載'}
        </Button>
      </div>
    </section>
  )
}
