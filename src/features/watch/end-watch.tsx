import { type FormEvent, useRef, useState } from 'react'
import { api, type ApiError, type Security, toApiError, validationError, type WatchEntry } from '@/api'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Field, Input } from '@/components/ui/field'
import { closeDialog } from '@/dialogs'
import { refreshData } from '@/lib/use-api'
import { focus } from '@/lib/utils'

interface EndWatchProps {
  watch: WatchEntry
  security: Security
  today: string
  onCancel: () => void
}

/** 結束後無法復原，只能重新加入，因此先確認 */
export function EndWatch({ watch, security, today, onCancel }: EndWatchProps) {
  const [endedDate, setEndedDate] = useState(today)
  const [error, setError] = useState<ApiError | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const isLocked = useRef(false)

  async function end(event: FormEvent) {
    event.preventDefault()
    if (isLocked.current) return
    isLocked.current = true
    setIsSaving(true)
    try {
      if (endedDate > (await api.getAppInfo()).today) {
        throw validationError('invalid', '不可晚於今天', 'endedDate')
      }
      await api.endWatchEntry(watch.id, endedDate)
      refreshData()
      closeDialog()
    } catch (cause) {
      setError(toApiError(cause))
      setIsSaving(false)
      isLocked.current = false
    }
  }

  const isDateError = error?.data.kind === 'validation' && error.data.field === 'endedDate'
  return (
    <form onSubmit={end} noValidate>
      <p>
        {security.name} {security.symbol} 這次的觀察會留在時間軸，之後可以重新加入。
      </p>
      <Field label="結束日" error={isDateError ? error.message : null} className="mt-4">
        <Input
          type="date"
          value={endedDate}
          min={watch.addedDate}
          max={today}
          onChange={(event) => {
            setEndedDate(event.target.value)
            setError(null)
          }}
        />
      </Field>
      <p className="mt-3 text-label text-muted">剛才修改但還沒儲存的內容不會保留。</p>
      {error && !isDateError && (
        <p role="alert" className="mt-3 font-medium">
          {error.message}
        </p>
      )}
      <DialogFooter>
        {/* 原本的按鈕已經隱藏，焦點移到這裡 */}
        <Button ref={focus} variant="outline" onClick={onCancel}>
          取消
        </Button>
        <Button type="submit" disabled={isSaving}>
          結束觀察
        </Button>
      </DialogFooter>
    </form>
  )
}
