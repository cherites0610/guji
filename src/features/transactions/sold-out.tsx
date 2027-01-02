import { useRef, useState } from 'react'
import { api, type ApiError, type Security, toApiError, type WatchEntry } from '@/api'
import { SummaryList, type SummaryRow } from '@/components/card'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { closeDialog, openDialog } from '@/dialogs'
import { formatDate, formatDecimal } from '@/lib/format'
import { refreshData } from '@/lib/use-api'
import { focus } from '@/lib/utils'

interface SoldOutProps {
  security: Security
  /** 進行中的觀察 */
  watch: WatchEntry | null
}

/** 全部賣出後詢問是否繼續觀察。交易已經存好，直接關閉等於不改變觀察 */
export function SoldOut({ security, watch }: SoldOutProps) {
  const [error, setError] = useState<ApiError | null>(null)
  const isLocked = useRef(false)

  async function end({ id, addedDate }: WatchEntry) {
    if (isLocked.current) return
    isLocked.current = true
    try {
      const { today } = await api.getAppInfo()
      await api.endWatchEntry(id, today < addedDate ? addedDate : today)
      refreshData()
      closeDialog()
    } catch (cause) {
      setError(toApiError(cause))
      isLocked.current = false
    }
  }

  if (!watch) {
    return (
      <>
        <p>交易已儲存。要加入觀察，繼續追蹤這檔股票嗎？</p>
        <DialogFooter>
          <Button variant="outline" onClick={closeDialog}>
            不用
          </Button>
          <Button
            ref={focus}
            onClick={() => openDialog({ name: 'watch', securityId: security.id })}
          >
            加入觀察
          </Button>
        </DialogFooter>
      </>
    )
  }

  const rows: SummaryRow[] = []
  if (watch.targetPrice) rows.push({ label: '目標價', value: formatDecimal(watch.targetPrice) })
  if (watch.nextReviewDate) {
    rows.push({ label: '下次檢視', value: formatDate(watch.nextReviewDate) })
  }
  return (
    <>
      <p>
        交易已儲存。要繼續觀察這檔股票嗎？
        {rows.length > 0 && '繼續的話，以下設定不變。'}
      </p>
      {rows.length > 0 && (
        <div className="mt-4 rounded-section bg-subtle px-4.5 py-3">
          <SummaryList rows={rows} />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-4 font-medium">
          {error.message}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={() => end(watch)}>
          結束觀察
        </Button>
        <Button ref={focus} onClick={closeDialog}>
          繼續觀察
        </Button>
      </DialogFooter>
    </>
  )
}
