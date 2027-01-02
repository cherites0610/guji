import type { Decimal } from 'decimal.js'
import type { TransactionInput, TransactionType } from '@/api'
import { SummaryList, type SummaryRow } from '@/components/card'
import { ProfitLoss } from '@/components/profit-loss'
import { Exact } from '@/domain/exact'
import { netAmount } from '@/domain/fees'
import { formatDecimal } from '@/lib/format'
import type { Analysis, Holding } from './form'

const NONE = '—'

interface TransactionSummaryProps {
  type: TransactionType
  analysis: Analysis
}

/** 輸入時即時顯示金額，以及記錄之後的庫存與損益 */
export function TransactionSummary({ type, analysis }: TransactionSummaryProps) {
  const { total, rows } = describe(type, analysis.input)
  return (
    <section aria-label="試算結果" className="rounded-card bg-subtle p-4.5">
      <SummaryList rows={rows} />
      {total && (
        <dl className="mt-1.5 flex items-baseline justify-between gap-3">
          <dt className="text-muted">{total.label}</dt>
          <dd className="text-dialog font-medium">{total.value}</dd>
        </dl>
      )}
      <h3 className="mt-4 mb-2 border-t border-line pt-4 font-bold">記錄之後</h3>
      <SummaryList rows={describeAfter(type, analysis)} />
    </section>
  )
}

function describe(
  type: TransactionType,
  input: TransactionInput | null,
): { rows: SummaryRow[]; total?: SummaryRow } {
  const money = (name: 'amount' | 'fee' | 'tax' | 'nhiPremium') =>
    input ? formatDecimal(input[name]) : NONE
  const shares = input
    ? `${formatDecimal(String(input.sharesDelta), { signed: true })} 股`
    : NONE
  switch (type) {
    case 'buy':
    case 'sell': {
      const rows = [
        { label: '成交金額', value: money('amount') },
        { label: '手續費', value: money('fee') },
      ]
      if (type === 'sell') rows.push({ label: '證交稅', value: money('tax') })
      const value = input ? formatDecimal(netAmount(type, input)) : NONE
      return { rows, total: { label: type === 'buy' ? '應付金額' : '實收金額', value } }
    }
    case 'opening':
      return { rows: [{ label: '總成本', value: money('amount') }] }
    case 'cash_dividend':
      return {
        rows: [
          { label: '股利總額', value: money('amount') },
          { label: '匯費', value: money('fee') },
          { label: '健保補充保費', value: money('nhiPremium') },
        ],
        total: { label: '實收股利', value: input ? formatDecimal(netDividend(input)) : NONE },
      }
    case 'stock_dividend':
      return {
        rows: [
          { label: '配發股數', value: shares },
          { label: '實收現金', value: input ? formatDecimal(netDividend(input)) : NONE },
        ],
      }
    case 'split':
      return {
        rows: [
          { label: '股數增減', value: shares },
          { label: '折發現金', value: money('amount') },
        ],
      }
    case 'capital_reduction':
      return {
        rows: [
          { label: '股數增減', value: shares },
          { label: '退還現金', value: money('amount') },
        ],
      }
  }
}

function netDividend({ amount, fee, nhiPremium }: TransactionInput): Decimal {
  return new Exact(amount).minus(fee).minus(nhiPremium)
}

function describeAfter(type: TransactionType, { original, after, step }: Analysis): SummaryRow[] {
  const rows: SummaryRow[] = [
    { label: '庫存', value: after ? formatHeld(after) : NONE },
    { label: '均價', value: after ? formatAverage(after) : NONE },
  ]
  if (type !== 'opening' && type !== 'sell' && type !== 'cash_dividend' && original?.average) {
    rows.push({ label: '原本均價', value: formatAverage(original) })
  }
  if (type === 'sell' || step?.realized) {
    const value = step?.realized ? <ProfitLoss value={step.realized} /> : NONE
    rows.push({ label: '這筆損益', value })
  }
  if (type === 'cash_dividend' || type === 'stock_dividend') {
    rows.push({
      label: '累計股利',
      value: after ? formatDecimal(after.dividends, { digits: 0 }) : NONE,
    })
  }
  return rows
}

export function formatHeld({ shares }: Holding) {
  return `${formatDecimal(String(shares))} 股`
}

/** 沒有庫存時沒有均價 */
export function formatAverage({ average }: Holding) {
  return average ? formatDecimal(average, { digits: 2 }) : NONE
}
