import { type ReactNode, useState } from 'react'
import { api, type Security } from '@/api'
import { Button } from '@/components/ui/button'
import type { AppDialog } from '@/dialogs'
import { loadStocks } from '@/features/stock/stock-data'
import { useApi } from '@/lib/use-api'

const LIMIT = 20

interface SearchResultsProps {
  /** 已去除前後空白，不可為空 */
  keyword: string
  onOpenStock: (securityId: number) => void
  onOpenDialog: (dialog: AppDialog) => void
}

export function SearchResults({ keyword, onOpenStock, onOpenDialog }: SearchResultsProps) {
  const mine = useApi('search-mine', loadStocks)
  const found = useApi(`search-${keyword}`, () => search(keyword))
  // 輸入時保留前一次的結果，清單才不會閃爍
  const [shown, setShown] = useState(found.data)
  if (found.data && found.data !== shown) setShown(found.data)

  const error = mine.error ?? found.error
  if (error) {
    return (
      <Popup>
        <p role="alert">無法搜尋：{error.message}</p>
      </Popup>
    )
  }
  if (!mine.data || !shown) return null

  const mineIds = new Set(mine.data.map((stock) => stock.security.id))
  const matched = mine.data
    .filter((stock) => matches(stock.security, keyword))
    .toSorted((a, b) => exactness(b.security, keyword) - exactness(a.security, keyword))
  const others = shown.filter((security) => !mineIds.has(security.id)).slice(0, LIMIT)
  if (matched.length === 0 && others.length === 0) {
    if (!found.data) return null
    return (
      <Popup>
        <output className="block">找不到「{keyword}」</output>
        <p className="mb-3 text-label text-muted">可以自己新增這檔股票。</p>
        <Button
          variant="outline"
          size="small"
          onClick={() => onOpenDialog({ name: 'security' })}
        >
          手動新增股票
        </Button>
      </Popup>
    )
  }
  return (
    <Popup>
      <Group title="我的股票" count={matched.length}>
        {matched.map(({ security, summary }) => (
          <li key={security.id}>
            <button
              type="button"
              // 結果還是前一次的內容時，不讓 Enter 開錯股票
              data-result={found.data ? '' : undefined}
              onClick={() => onOpenStock(security.id)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-item px-2 py-1.5 text-left hover:bg-subtle"
            >
              <Name {...security} />
              <span className="text-label text-muted">
                {summary.status !== '其他' && summary.status}
              </span>
            </button>
          </li>
        ))}
      </Group>
      <Group title="其他股票" count={others.length}>
        {others.map((security) => (
          <li key={security.id} className="flex items-center gap-1.5 py-1">
            <Name {...security} />
            <Button
              variant="outline"
              size="small"
              aria-label={`觀察${security.name}`}
              onClick={() => onOpenDialog({ name: 'watch', securityId: security.id })}
            >
              觀察
            </Button>
            <Button
              variant="outline"
              size="small"
              aria-label={`買進${security.name}`}
              onClick={() =>
                onOpenDialog({
                  name: 'transaction',
                  securityId: security.id,
                  transactionType: 'buy',
                })
              }
            >
              買進
            </Button>
          </li>
        ))}
      </Group>
    </Popup>
  )
}

/** 結果包含我的股票，因此多取一些，其他股票才不會被擠掉 */
async function search(keyword: string) {
  const mine = await api.listMySecurities()
  return api.searchSecurities(keyword, LIMIT + mine.length)
}

/** 與 `searchSecurities` 相同的規則，但沒有筆數上限 */
function matches({ symbol, name }: Security, keyword: string) {
  const upper = keyword.toUpperCase()
  return symbol.toUpperCase().startsWith(upper) || name.toUpperCase().includes(upper)
}

function exactness({ symbol }: Security, keyword: string) {
  return Number(symbol.toUpperCase() === keyword.toUpperCase())
}

function Popup({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="搜尋結果"
      // 點到空白處時焦點仍在裡面，才不會關閉
      tabIndex={-1}
      className="absolute top-full left-0 z-10 mt-1.5 max-h-[calc(100dvh-5rem)] w-80 overflow-y-auto rounded-card border border-line bg-page px-5 py-4 shadow-popup outline-none"
    >
      {children}
    </section>
  )
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null
  return (
    <section className="not-first:mt-4">
      <h2 className="mb-1 text-label text-muted">{title}</h2>
      <ul>{children}</ul>
    </section>
  )
}

function Name({ name, symbol }: Security) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium">{name}</span>
      <span className="block text-label text-muted">{symbol}</span>
    </span>
  )
}
