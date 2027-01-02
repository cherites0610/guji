import type { ReactNode } from 'react'
import type { Security } from '@/api'
import { Card, SummaryList } from '@/components/card'
import { ProfitLoss } from '@/components/profit-loss'
import { describeDistance } from '@/features/stock/stock-data'
import { formatDecimal, formatMonthDay } from '@/lib/format'
import { toHref } from '@/router'
import type { Overview } from './overview-data'

export function OverviewCards({ overview }: { overview: Overview }) {
  const { total, hasPrice, reviews, watching } = overview
  return (
    <>
      <Card title="未實現損益">
        {hasPrice ? (
          <>
            <ProfitLoss value={total.unrealized} className="block text-profit font-medium" />
            {total.unrealizedRatio && <ProfitLoss percent value={total.unrealizedRatio} />}
          </>
        ) : (
          <p className="text-muted">沒有收盤價，無法計算。</p>
        )}
        {hasPrice && total.unpriced > 0 && (
          <p className="text-label text-muted">不含沒有收盤價的 {total.unpriced} 檔</p>
        )}
      </Card>
      <Card>
        <SummaryList
          rows={[
            { label: '已實現損益', value: <ProfitLoss value={total.realized} /> },
            { label: '累計股利', value: formatDecimal(total.dividends, { digits: 0 }) },
            {
              label: '含息總損益',
              value: hasPrice ? <ProfitLoss value={total.total} className="font-bold" /> : '—',
            },
          ]}
        />
      </Card>
      {reviews.length > 0 && (
        <Card title="該檢視了">
          <ul className="flex flex-col gap-2">
            {reviews.map(({ security, reason, date, daysLeft }) => (
              <StockRow
                key={security.id}
                security={security}
                className="font-medium"
                value={
                  daysLeft > 0 ? (
                    formatMonthDay(date)
                  ) : (
                    <strong>{daysLeft === 0 ? '今天' : `過了 ${-daysLeft} 天`}</strong>
                  )
                }
              >
                {reason && <p className="truncate text-label text-muted">{reason}</p>}
              </StockRow>
            ))}
          </ul>
        </Card>
      )}
      {watching.length > 0 && (
        <Card title="觀察中">
          <ul className="flex flex-col gap-1.5">
            {watching.map(({ security, price, watch }) => (
              <StockRow
                key={security.id}
                security={security}
                className="text-muted"
                value={describeDistance(price, watch) ?? '—'}
              />
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}

/** 整列可點擊，開啟個股頁 */
function StockRow({
  security,
  className,
  value,
  children,
}: {
  security: Security
  className: string
  value: ReactNode
  children?: ReactNode
}) {
  return (
    <li className="relative">
      <div className="flex items-baseline justify-between gap-3">
        <a
          href={toHref({ page: 'stock', securityId: security.id })}
          className={`min-w-0 truncate after:absolute after:inset-0 ${className}`}
        >
          {security.name}
        </a>
        <span className="shrink-0">{value}</span>
      </div>
      {children}
    </li>
  )
}
