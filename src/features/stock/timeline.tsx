import { type ReactNode, useMemo, useState } from 'react'
import type { IsoDate, Note, Transaction, WatchEntry } from '@/api'
import { ProfitLoss } from '@/components/profit-loss'
import { Button } from '@/components/ui/button'
import { FilterGroup } from '@/components/ui/filter-group'
import { openDialog } from '@/dialogs'
import type { LedgerStep } from '@/domain/ledger'
import { buildTimeline, compare, daysBetween, type TimelineItem } from '@/domain/portfolio'
import { formatDecimal, formatMonthDay } from '@/lib/format'
import { noteTypeLabels, transactionTypeLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { navigate } from '@/router'
import { plainText, summarizeNote } from './note-text'
import { formatNearDate, type Stock } from './stock-data'

const filters = [
  { value: 'all', label: '全部' },
  { value: 'trade', label: '交易' },
  { value: 'dividend', label: '股利' },
  { value: 'note', label: '筆記' },
  { value: 'watch', label: '觀察' },
] as const

type Filter = (typeof filters)[number]['value']

export function Timeline({ stock }: { stock: Stock }) {
  const { security, summary, notes, watchEntries } = stock
  const [filter, setFilter] = useState<Filter>('all')
  const items = useMemo(
    () => buildTimeline(summary, notes, watchEntries),
    [summary, notes, watchEntries],
  )
  const shown = items.filter((item) => filter === 'all' || categoryOf(item) === filter)
  return (
    <section aria-label="時間軸" className="mt-5">
      <div className="-ml-3 flex items-center justify-between gap-3">
        <FilterGroup label="紀錄類型" options={filters} value={filter} onChange={setFilter} />
        <Button
          variant="outline"
          onClick={() => openDialog({ name: 'transaction', securityId: security.id })}
        >
          新增交易
        </Button>
      </div>
      {shown.length === 0 && <p className="mt-6 text-muted">沒有符合的紀錄。</p>}
      {groupByYear(shown).map(([year, group]) => (
        <section key={year} className="mt-4">
          <h2 className="text-label text-muted">{year}</h2>
          <ol className="divide-y divide-line">
            {group.map((item) => (
              <Row key={keyOf(item)} item={item} />
            ))}
          </ol>
        </section>
      ))}
    </section>
  )
}

function categoryOf(item: TimelineItem): Filter {
  if (item.kind === 'note') return 'note'
  if (item.kind !== 'transaction') return 'watch'
  return item.step.event.type.endsWith('dividend') ? 'dividend' : 'trade'
}

function keyOf(item: TimelineItem) {
  if (item.kind === 'note') return `note-${item.note.id}`
  if (item.kind === 'transaction') return `transaction-${item.step.event.id}`
  return `${item.kind}-${item.watch.id}`
}

/** 傳入的項目已依日期排列 */
export function groupByYear<T extends { date: IsoDate }>(items: T[]) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const year = item.date.slice(0, 4)
    const group = groups.get(year)
    if (group) group.push(item)
    else groups.set(year, [item])
  }
  return [...groups]
}

function Row({ item }: { item: TimelineItem }) {
  return (
    <DatedRow date={item.date} label={formatMonthDay(item.date)}>
      <Content item={item} />
    </DatedRow>
  )
}

/** 日期在左、內容在右的一列 */
export function DatedRow({
  date,
  label,
  isWide = false,
  children,
}: {
  date: IsoDate
  label: string
  /** 清單中有日期帶年份時，每一列都留寬一點才會對齊 */
  isWide?: boolean
  children: ReactNode
}) {
  return (
    <li className="relative flex items-baseline gap-2 py-3.5">
      <time dateTime={date} className={cn('shrink-0 text-muted', isWide ? 'min-w-23' : 'min-w-11')}>
        {label}
      </time>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  )
}

function Content({ item }: { item: TimelineItem }) {
  switch (item.kind) {
    case 'note':
      return <NoteContent note={item.note} />
    case 'transaction':
      return <TransactionContent {...item} />
    case 'watch-start':
      return <WatchStart watch={item.watch} />
    case 'watch-end':
      return <WatchEnd watch={item.watch} />
  }
}

/** 可點擊範圍為整列 */
function RowButton({
  label,
  onClick,
  children,
}: {
  label?: string
  onClick: () => void
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={children ? 'text-left font-bold after:absolute after:inset-0' : 'absolute inset-0'}
    >
      {children}
    </button>
  )
}

/** `stockName` 用於混合多檔股票的清單 */
export function NoteContent({ note, stockName }: { note: Note; stockName?: string }) {
  const open = () => navigate({ page: 'note', noteId: note.id })
  const type = (
    <span className="shrink-0 text-label text-muted">
      {stockName && `${stockName}，`}
      {noteTypeLabels[note.type]}
    </span>
  )
  const body = <p className="text-note whitespace-pre-wrap">{summarizeNote(note.body)}</p>
  return (
    <>
      {note.title ? (
        <>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-note">
            <RowButton onClick={open}>{note.title}</RowButton>
            {type}
          </div>
          {body}
        </>
      ) : (
        <div className="flex items-baseline justify-between gap-3">
          <RowButton label={`修改 ${formatMonthDay(note.noteDate)} 的筆記`} onClick={open} />
          <div className="min-w-0 flex-1">{body}</div>
          {type}
        </div>
      )}
      {note.tags.length > 0 && (
        <p className="mt-1 flex flex-wrap gap-x-2.5 text-label text-muted">
          {note.tags.map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </p>
      )}
    </>
  )
}

/** 名稱、說明與靠右的金額 */
function Heading({
  title,
  onClick,
  children,
  amount,
}: {
  title: string
  onClick: () => void
  children: ReactNode
  amount?: ReactNode
}) {
  return (
    <div className="flex gap-4">
      <div className="w-15.5 shrink-0">
        <RowButton onClick={onClick}>{title}</RowButton>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
      {amount && <div className="shrink-0 text-right">{amount}</div>}
    </div>
  )
}

function TransactionContent({
  step,
  reasons,
  buyReasons,
}: Extract<TimelineItem, { kind: 'transaction' }>) {
  const { event, realized } = step
  const fees = describeFees(event)
  const isSale = event.type === 'sell'
  return (
    <>
      <Heading
        title={transactionTypeLabels[event.type]}
        onClick={() => openDialog({ name: 'transaction', transactionId: event.id })}
        amount={
          <>
            {hasAmount(event) && (
              <p className="font-medium">{formatDecimal(event.amount, { digits: 0 })}</p>
            )}
            {realized && (
              <p className="text-label text-muted">
                已實現 <ProfitLoss value={realized} />
              </p>
            )}
          </>
        }
      >
        <p>{describeTransaction(step)}</p>
        {fees && <p className="text-label text-muted">{fees}</p>}
      </Heading>
      {isSale && (reasons.length > 0 || buyReasons.length > 0) && (
        <div className="mt-2.5 grid grid-cols-2 gap-5 rounded-section bg-subtle px-4.5 py-3">
          <div>
            <h3 className="mb-1 text-label text-muted">當初買進的理由</h3>
            {buyReasons.length === 0 && <p className="text-muted">沒有寫下理由。</p>}
            {buyReasons.map((note) => (
              <p key={note.id} className="leading-7 whitespace-pre-wrap">
                <span className="mr-3.5">{formatNearDate(note.noteDate, event.eventDate)}</span>
                {plainText(note.body)}
              </p>
            ))}
          </div>
          <div>
            <h3 className="mb-1 text-label text-muted">賣出檢討</h3>
            {reasons.length === 0 && <p className="text-muted">還沒有寫檢討。</p>}
            <Reasons notes={reasons} className="leading-7" />
          </div>
        </div>
      )}
      {!isSale && <Reasons notes={reasons} className="mt-1.5 text-note" />}
    </>
  )
}

function Reasons({ notes, className }: { notes: Note[]; className: string }) {
  return notes.map((note) => (
    <p key={note.id} className={`whitespace-pre-wrap ${className}`}>
      {plainText(note.body)}
    </p>
  ))
}

/** 分割等沒有金額的交易不顯示 0 */
function hasAmount({ type, amount }: Transaction) {
  return type === 'opening' || type === 'buy' || type === 'sell' || !/^[0.]+$/.test(amount)
}

/** 不帶正負號 */
function formatShares(shares: number) {
  return `${formatDecimal(String(Math.abs(shares)))} 股`
}

function describeTransaction({ event, shares }: LedgerStep<Transaction>) {
  const { type, sharesDelta, price, perShare } = event
  const changed = `${sharesDelta < 0 ? '減少' : '增加'} ${formatShares(sharesDelta)}`
  const perShareText = perShare && `每股 ${formatDecimal(perShare)} 元`
  switch (type) {
    case 'opening':
      return formatShares(sharesDelta)
    case 'buy':
    case 'sell':
      return `${formatShares(sharesDelta)}，每股 ${formatDecimal(price ?? '0')}`
    case 'cash_dividend':
      return [perShareText, formatShares(shares)].filter(Boolean).join('，')
    case 'stock_dividend':
      return [perShareText, `配發 ${formatShares(sharesDelta)}`].filter(Boolean).join('，')
    case 'split':
    case 'capital_reduction':
      return `${changed}，之後 ${formatShares(shares)}`
  }
}

function describeFees({ type, fee, tax, nhiPremium, payDate, eventDate }: Transaction) {
  const isTrade = type === 'buy' || type === 'sell'
  const costs = [
    [isTrade ? '手續費' : '匯費', fee],
    ['證交稅', tax],
    ['健保補充保費', nhiPremium],
  ] as const
  return [
    ...costs
      .filter(([, value]) => !/^[0.]+$/.test(value))
      .map(([label, value]) => `${label} ${formatDecimal(value)}`),
    ...(payDate ? [`${formatNearDate(payDate, eventDate)} 入帳`] : []),
  ].join('，')
}

const editWatch = (watch: WatchEntry) => openDialog({ name: 'watch', watchEntryId: watch.id })

function WatchStart({ watch }: { watch: WatchEntry }) {
  return (
    <>
      <Heading title="加入觀察" onClick={() => editWatch(watch)}>
        {describeWatch(watch)}
      </Heading>
      {watch.reason && <p className="mt-1.5 text-note whitespace-pre-wrap">{watch.reason}</p>}
    </>
  )
}

function describeWatch({ priceAtAdd, targetPrice }: WatchEntry) {
  const parts: string[] = []
  if (priceAtAdd) parts.push(`當時 ${formatDecimal(priceAtAdd)}`)
  if (targetPrice) {
    const target = formatDecimal(targetPrice)
    const change = priceAtAdd ? compare(priceAtAdd, targetPrice).amount : null
    if (!change || change.isZero()) parts.push(`目標價 ${target}`)
    else parts.push(`等 ${target} ${change.isNegative() ? '以下' : '以上'}`)
  }
  return parts.join('，')
}

function WatchEnd({ watch }: { watch: WatchEntry }) {
  return (
    <Heading title="結束觀察" onClick={() => editWatch(watch)}>
      {watch.endedDate && `觀察了 ${daysBetween(watch.addedDate, watch.endedDate)} 天`}
    </Heading>
  )
}
