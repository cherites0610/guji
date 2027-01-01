import type { Decimal } from 'decimal.js'
import { formatDecimal, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'

interface ProfitLossProps {
  value: string | Decimal
  /** 以百分比顯示，例如 `0.1115` 為 `+11.15%` */
  percent?: boolean
  className?: string
}

/** 帶正負號與漲跌色的損益。一般金額直接用 `formatDecimal` */
export function ProfitLoss({ value, percent = false, className }: ProfitLossProps) {
  const text = percent
    ? formatPercent(value, { signed: true })
    : formatDecimal(value, { digits: 0, signed: true })
  return (
    <span
      className={cn(text.startsWith('+') && 'text-gain', text.startsWith('−') && 'text-loss', className)}
    >
      {text}
    </span>
  )
}
