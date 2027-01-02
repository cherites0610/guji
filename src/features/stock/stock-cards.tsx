import type { Decimal } from 'decimal.js'
import type { WatchEntry } from '@/api'
import { Card, SummaryList, type SummaryRow } from '@/components/card'
import { ProfitLoss } from '@/components/profit-loss'
import { Button } from '@/components/ui/button'
import { openDialog } from '@/dialogs'
import { averageCost } from '@/domain/ledger'
import { buyReasons, compare, daysBetween } from '@/domain/portfolio'
import { formatDate, formatDecimal, formatMonthDay, formatPercent } from '@/lib/format'
import { plainText } from './note-text'
import { formatNearDate, type Stock, targetDistance } from './stock-data'

/** 右側卡片，依狀態顯示不同內容 */
export function StockCards({ stock }: { stock: Stock }) {
  switch (stock.summary.status) {
    case '持有中':
      return (
        <>
          <HoldingCard stock={stock} />
          <Card>
            <SummaryList
              rows={[
                { label: '已實現損益', value: <ProfitLoss value={stock.summary.realized} /> },
                ...totalRows(stock),
              ]}
            />
          </Card>
          <BuyReasonsCard stock={stock} />
          {stock.watch ? (
            <WatchCard stock={stock} watch={stock.watch} />
          ) : (
            <NoWatchCard stock={stock} />
          )}
        </>
      )
    case '觀察中':
      return (
        stock.watch && (
          <>
            <TargetCard stock={stock} watch={stock.watch} />
            <ReviewCard stock={stock} watch={stock.watch} />
            {stock.watch.reason && (
              <Card title="為什麼觀察">
                <p className="whitespace-pre-wrap">{stock.watch.reason}</p>
              </Card>
            )}
            {stock.summary.steps.length > 0 && <RealizedCard stock={stock} />}
          </>
        )
      )
    case '已出清':
      return (
        <>
          <RealizedCard stock={stock} />
          <AfterSaleCard stock={stock} />
          <NoWatchCard stock={stock} />
        </>
      )
    case '其他':
      return <NoWatchCard stock={stock} />
  }
}

function HoldingCard({ stock: { summary } }: { stock: Stock }) {
  const { shares, cost, marketValue, unrealized, unrealizedRatio } = summary
  const average = averageCost(summary)
  return (
    <Card title="未實現損益">
      {unrealized ? (
        <BigProfitLoss value={unrealized} ratio={unrealizedRatio} />
      ) : (
        <p className="mb-3 text-muted">沒有收盤價，無法計算。</p>
      )}
      <SummaryList
        rows={[
          { label: '庫存', value: `${formatDecimal(String(shares))} 股` },
          { label: '均價', value: average && formatDecimal(average, { digits: 2 }) },
          { label: '成本', value: formatDecimal(cost, { digits: 0 }) },
          { label: '市值', value: marketValue ? formatDecimal(marketValue, { digits: 0 }) : '—' },
        ]}
      />
    </Card>
  )
}

function BigProfitLoss({ value, ratio }: { value: Decimal; ratio: Decimal | null }) {
  return (
    <div className="mb-3">
      <ProfitLoss value={value} className="block text-profit font-medium" />
      {ratio && <ProfitLoss percent value={ratio} />}
    </div>
  )
}

function totalRows({ summary: { dividends, total } }: Stock): SummaryRow[] {
  return [
    { label: '累計股利', value: formatDecimal(dividends, { digits: 0 }) },
    {
      label: '含息總損益',
      value: total ? <ProfitLoss value={total} className="font-bold" /> : '—',
    },
  ]
}

function RealizedCard({ stock }: { stock: Stock }) {
  const { realized, realizedRatio } = stock.summary
  return (
    <Card title="已實現損益">
      <BigProfitLoss value={realized} ratio={realizedRatio} />
      <SummaryList rows={totalRows(stock)} />
    </Card>
  )
}

function BuyReasonsCard({ stock: { summary, notes, today } }: { stock: Stock }) {
  const reasons = buyReasons(summary, notes)
  if (reasons.length === 0) return null
  const firstId = summary.periods.at(-1)?.steps[0]?.event.id
  const labelOf = (transactionId: number | null) => {
    if (transactionId === null) return ''
    return transactionId === firstId ? ' 買進' : ' 加碼'
  }
  return (
    <Card title="為什麼持有">
      <ul className="flex flex-col gap-3">
        {reasons.map(({ id, noteDate, transactionId, body }) => (
          <li key={id}>
            <p className="text-label text-muted">
              {formatNearDate(noteDate, today)}
              {labelOf(transactionId)}
            </p>
            <p className="whitespace-pre-wrap">{plainText(body)}</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}

interface WatchProps {
  stock: Stock
  watch: WatchEntry
}

function WatchCard({ stock: { price }, watch }: WatchProps) {
  const distance = targetDistance(price, watch)
  const rows: SummaryRow[] = [
    { label: '目標價', value: watch.targetPrice ? formatDecimal(watch.targetPrice) : '未設定' },
  ]
  if (distance) {
    rows.push({
      label: '還差',
      value: distance.reached ? '已到價' : formatPercent(distance.ratio.abs(), { digits: 1 }),
    })
  }
  rows.push({
    label: '下次檢視',
    value: watch.nextReviewDate ? formatDate(watch.nextReviewDate) : '未設定',
  })
  return (
    <Card title="觀察" action={<EditWatch {...watch} />}>
      <SummaryList rows={rows} />
    </Card>
  )
}

function EditWatch({ id }: WatchEntry) {
  return (
    <Button
      variant="link"
      aria-label="編輯觀察"
      onClick={() => openDialog({ name: 'watch', watchEntryId: id })}
    >
      編輯
    </Button>
  )
}

function TargetCard({ stock: { price }, watch }: WatchProps) {
  const { priceAtAdd, targetPrice } = watch
  const distance = targetDistance(price, watch)
  const sinceAdded = price && priceAtAdd && compare(priceAtAdd, price.close).ratio
  return (
    <Card title="距離目標價">
      {distance && targetPrice ? (
        <div className="mb-3">
          <p className="text-profit font-medium">
            {distance.reached ? '已到價' : formatPercent(distance.ratio.abs(), { digits: 1 })}
          </p>
          <p className="text-muted">
            {describeTarget(distance, watch)}
          </p>
        </div>
      ) : (
        <p className="mb-3 text-muted">
          {targetPrice
            ? `沒有收盤價，無法計算。目標價 ${formatDecimal(targetPrice)}`
            : '沒有設定目標價。'}
        </p>
      )}
      <SummaryList
        rows={[
          { label: '加入時', value: priceAtAdd ? formatDecimal(priceAtAdd) : '未記錄' },
          { label: '加入至今', value: sinceAdded ? <ProfitLoss percent value={sinceAdded} /> : '—' },
        ]}
      />
    </Card>
  )
}

function describeTarget(
  { amount, reached }: NonNullable<ReturnType<typeof targetDistance>>,
  { priceAtAdd, targetPrice }: WatchEntry,
) {
  const target = formatDecimal(targetPrice ?? '0')
  if (reached) return `目標價 ${target}`
  const difference = formatDecimal(amount.abs())
  // 不知道加入時的股價，就無法得知在等上漲或下跌
  if (!priceAtAdd) return `目標價 ${target}，相差 ${difference}`
  return `再${amount.isNegative() ? '跌' : '漲'} ${difference} 就到 ${target}`
}

function ReviewCard({ stock: { today }, watch }: WatchProps) {
  const { nextReviewDate } = watch
  return (
    <Card title="下次檢視" action={<EditWatch {...watch} />}>
      {nextReviewDate ? (
        <SummaryList
          rows={[
            {
              label: formatMonthDay(nextReviewDate),
              value: describeDaysLeft(daysBetween(today, nextReviewDate)),
            },
          ]}
        />
      ) : (
        <p className="text-muted">沒有設定檢視日。</p>
      )}
    </Card>
  )
}

function describeDaysLeft(days: number) {
  if (days === 0) return '今天'
  return days > 0 ? `還有 ${days} 天` : `已過 ${-days} 天`
}

function AfterSaleCard({ stock: { summary, price } }: { stock: Stock }) {
  const last = summary.periods.at(-1)?.steps.at(-1)?.event
  // 因減資等原因出清時沒有賣出價
  if (!last?.price) return null
  // 賣出當天的收盤價還沒更新時，不拿賣出前的價格比較
  const isNewer = price && price.date >= last.eventDate
  const change = isNewer && compare(last.price, price.close).ratio
  return (
    <Card title="賣出之後">
      <SummaryList
        rows={[
          { label: '賣出價', value: formatDecimal(last.price) },
          { label: '目前收盤', value: price ? formatDecimal(price.close) : '沒有收盤價' },
          { label: '賣出至今', value: change ? <ProfitLoss percent value={change} /> : '—' },
        ]}
      />
    </Card>
  )
}

function NoWatchCard({ stock: { security, summary } }: { stock: Stock }) {
  return (
    <Card title="觀察">
      <p className="text-muted">沒有進行中的觀察。</p>
      <Button
        variant="outline"
        className="mt-4 w-full"
        onClick={() => openDialog({ name: 'watch', securityId: security.id })}
      >
        {summary.status === '已出清' ? '重新加入觀察' : '加入觀察'}
      </Button>
    </Card>
  )
}
