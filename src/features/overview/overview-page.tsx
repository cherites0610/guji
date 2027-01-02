import { ErrorPage, Page } from '@/components/page'
import { Button } from '@/components/ui/button'
import { openDialog } from '@/dialogs'
import { DatedRow, NoteContent } from '@/features/stock/timeline'
import { formatNearDate } from '@/features/stock/stock-data'
import { formatDate, formatDecimal } from '@/lib/format'
import { useApi } from '@/lib/use-api'
import { Holdings } from './holdings'
import { OverviewCards } from './overview-cards'
import { loadOverview, type Overview } from './overview-data'

export function OverviewPage() {
  const { data: overview, error } = useApi('overview', loadOverview)
  if (error && !overview) return <ErrorPage title="無法顯示總覽" message={error.message} />
  if (!overview) return null
  return (
    <Page aside={<OverviewCards overview={overview} />}>
      {error && (
        <p role="alert" className="mb-4">
          無法更新畫面：{error.message}
        </p>
      )}
      <h1 className="sr-only">總覽</h1>
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-label text-muted">總市值</p>
          <p className="text-total font-medium">
            {overview.hasPrice ? formatDecimal(overview.total.marketValue, { digits: 0 }) : '—'}
          </p>
          <p className="text-label text-muted">{describeTotal(overview)}</p>
        </div>
        <Button onClick={() => openDialog({ name: 'transaction' })}>新增交易</Button>
      </header>
      <Holdings stocks={overview.holdings} priceDate={overview.priceDate} />
      <RecentNotes overview={overview} />
    </Page>
  )
}

function describeTotal({ total, holdings, priceDate }: Overview) {
  if (holdings.length === 0) return '目前沒有持股'
  const parts = [`成本 ${formatDecimal(total.cost, { digits: 0 })}`]
  if (priceDate) parts.push(`以 ${formatDate(priceDate)} 收盤價計算`)
  if (total.unpriced > 0) parts.push(`市值不含沒有收盤價的 ${total.unpriced} 檔`)
  return parts.join('，')
}

function RecentNotes({ overview: { notes, nameOf, today } }: { overview: Overview }) {
  if (notes.length === 0) return null
  const isWide = notes.some(({ noteDate }) => noteDate.slice(0, 4) !== today.slice(0, 4))
  return (
    <section className="mt-8">
      <h2 className="font-bold">最近筆記</h2>
      <ol className="mt-1 divide-y divide-line">
        {notes.map((note) => (
          <DatedRow
            key={note.id}
            date={note.noteDate}
            label={formatNearDate(note.noteDate, today)}
            isWide={isWide}
          >
            <NoteContent
              note={note}
              stockName={note.securityId === null ? undefined : nameOf.get(note.securityId)}
            />
          </DatedRow>
        ))}
      </ol>
    </section>
  )
}
