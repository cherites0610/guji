import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { openDialog } from '@/dialogs'
import { compare } from '@/domain/portfolio'
import { formatDate, formatDecimal, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PriceDialog } from './price-dialog'
import { describeStock, type Stock } from './stock-data'

export function StockHeader({ stock }: { stock: Stock }) {
  const { security, price } = stock
  const [isEditing, setIsEditing] = useState(false)
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-title font-bold">
          {security.name}{' '}
          <span className="text-dialog font-normal text-muted">{security.symbol}</span>
        </h1>
        <p className="text-label text-muted">
          {describeStock(stock)}{' '}
          <Button
            variant="link"
            aria-label="修改股票"
            onClick={() => openDialog({ name: 'security', securityId: security.id })}
          >
            修改
          </Button>
        </p>
      </div>
      <div className="shrink-0 text-right">
        {price ? (
          <p className="flex items-baseline justify-end gap-2">
            <span className="text-title font-medium">{formatDecimal(price.close)}</span>
            {price.previousClose && <DailyChange from={price.previousClose} to={price.close} />}
          </p>
        ) : (
          <p className="text-dialog leading-9 text-muted">沒有收盤價</p>
        )}
        <p className="text-label text-muted">
          {price && `${formatDate(price.date)} 收盤，${sourceOf(stock)} `}
          <Button
            variant="link"
            aria-label={price ? '修改收盤價' : '輸入收盤價'}
            onClick={() => setIsEditing(true)}
          >
            {price ? '修改' : '輸入'}
          </Button>
        </p>
      </div>
      {isEditing && <PriceDialog stock={stock} onClose={() => setIsEditing(false)} />}
    </header>
  )
}

function sourceOf({ security, price }: Stock) {
  if (price?.source === 'manual') return '手動輸入'
  return security.market === 'TWSE' ? '證交所' : '櫃買中心'
}

/** 與前一筆收盤價比較 */
function DailyChange({ from, to }: { from: string; to: string }) {
  const { amount, ratio } = compare(from, to)
  const isUp = amount.greaterThan(0)
  const isDown = amount.lessThan(0)
  return (
    <span className={cn(isUp && 'text-gain', isDown && 'text-loss')}>
      <span aria-hidden>{isUp ? '▲' : isDown && '▼'}</span>
      <span className="sr-only">{isUp ? '上漲' : isDown && '下跌'}</span>
      {formatDecimal(amount.abs())}
      {ratio && `（${formatPercent(ratio.abs())}）`}
    </span>
  )
}
