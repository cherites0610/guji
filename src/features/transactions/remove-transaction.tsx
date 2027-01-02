import { type ReactNode, useRef, useState } from 'react'
import { api, type ApiError, type Security, toApiError, type Transaction } from '@/api'
import { ProfitLoss } from '@/components/profit-loss'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { closeDialog } from '@/dialogs'
import { formatDate, formatDecimal } from '@/lib/format'
import { transactionTypeLabels } from '@/lib/labels'
import { refreshData } from '@/lib/use-api'
import { focus } from '@/lib/utils'
import { analyzeRemoval, type Holding } from './form'
import type { TransactionData } from './transaction-dialog'
import { Conflict } from './transaction-form'
import { formatAverage, formatHeld } from './transaction-summary'

interface RemoveTransactionProps {
  data: TransactionData
  transaction: Transaction
  security: Security
  onCancel: () => void
}

/** 刪除前列出庫存與損益的變化 */
export function RemoveTransaction(props: RemoveTransactionProps) {
  const { data, transaction, security, onCancel } = props
  const { before, after, problem } = analyzeRemoval(data.transactions, transaction)
  const [error, setError] = useState<ApiError | null>(null)
  const [isRemoving, setIsRemoving] = useState(false)
  const isLocked = useRef(false)

  async function remove() {
    if (isLocked.current) return
    isLocked.current = true
    setIsRemoving(true)
    try {
      await api.deleteTransaction(transaction.id)
      refreshData()
      closeDialog()
    } catch (cause) {
      setError(toApiError(cause))
      setIsRemoving(false)
      isLocked.current = false
    }
  }

  const hasNotes = data.notes.some((note) => note.transactionId === transaction.id)
  return (
    <>
      <p>
        {security.name} {security.symbol}，{describe(transaction)}
      </p>
      {after && <Changes before={before} after={after} />}
      {after && hasNotes && (
        <p className="mt-3 text-label text-muted">寫下的理由與檢討會保留成一般筆記。</p>
      )}
      {problem && (
        <Conflict
          message={`不能刪除。刪除後，${problem.message}。`}
          transactionId={problem.conflictId}
        />
      )}
      {error && (
        <p role="alert" className="mt-4 font-medium">
          {error.message}
        </p>
      )}
      <DialogFooter>
        {/* 原本的按鈕已經隱藏，焦點移到這裡 */}
        <Button ref={focus} variant="outline" onClick={onCancel}>
          取消
        </Button>
        {!problem && (
          <Button disabled={isRemoving} onClick={remove}>
            刪除
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

function describe({ type, eventDate, sharesDelta, price, amount }: Transaction) {
  const parts = [`${formatDate(eventDate)} ${transactionTypeLabels[type]}`]
  if (sharesDelta !== 0) parts.push(`${formatDecimal(String(Math.abs(sharesDelta)))} 股`)
  if (price) parts.push(`每股 ${formatDecimal(price)}`)
  if (type === 'cash_dividend') parts.push(`${formatDecimal(amount)} 元`)
  return parts.join('，')
}

function Changes({ before, after }: { before: Holding | null; after: Holding }) {
  const rows: [string, (holding: Holding) => ReactNode][] = [
    ['庫存', formatHeld],
    ['均價', formatAverage],
    ['已實現損益', ({ realized }) => <ProfitLoss value={realized} />],
  ]
  if (!before?.dividends.equals(after.dividends)) {
    rows.push(['累計股利', ({ dividends }) => formatDecimal(dividends, { digits: 0 })])
  }
  return (
    <table className="mt-4 w-full text-right">
      <thead className="text-label text-muted">
        <tr className="border-b border-line *:py-1 *:font-normal">
          <th scope="col" className="text-left">
            <span className="sr-only">項目</span>
          </th>
          <th scope="col">目前</th>
          <th scope="col">刪除後</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, format]) => (
          <tr key={label} className="*:pt-2">
            <th scope="row" className="text-left font-normal text-muted">
              {label}
            </th>
            <td>{before ? format(before) : '—'}</td>
            <td className="font-medium">{format(after)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
