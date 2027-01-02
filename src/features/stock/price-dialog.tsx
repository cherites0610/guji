import { type FormEvent, useState } from 'react'
import { api, type ApiError, toApiError } from '@/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, Input } from '@/components/ui/field'
import { refreshData } from '@/lib/use-api'
import type { Stock } from './stock-data'

interface PriceDialogProps {
  stock: Pick<Stock, 'security' | 'price' | 'today'>
  onClose: () => void
}

export function PriceDialog({ stock: { security, price, today }, onClose }: PriceDialogProps) {
  const [date, setDate] = useState(price?.date ?? today)
  const [close, setClose] = useState(price?.close ?? '')
  const [error, setError] = useState<ApiError | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    setIsSaving(true)
    try {
      const input = { securityId: security.id, date, close: close.replaceAll(',', '').trim() }
      await api.setManualPrice(input)
      refreshData()
      onClose()
    } catch (cause) {
      setError(toApiError(cause))
      setIsSaving(false)
    }
  }

  const field = error?.data.kind === 'validation' ? error.data.field : null
  const errorOf = (name: string) => (field === name ? error?.message : null)
  return (
    <Dialog title={`${security.name}的收盤價`} onClose={onClose} className="max-w-105">
      <form onSubmit={save} noValidate>
        <div className="grid grid-cols-2 gap-3">
          <Field label="日期" error={errorOf('date')}>
            <Input
              type="date"
              value={date}
              max={today}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
          <Field label="收盤價" error={errorOf('close')}>
            <Input
              inputMode="decimal"
              value={close}
              onChange={(event) => setClose(event.target.value)}
            />
          </Field>
        </div>
        <p className="mt-3 text-label text-muted">
          手動輸入的價格不會被自動更新覆蓋。畫面使用日期最新的收盤價。
        </p>
        {error && errorOf('date') === null && errorOf('close') === null && (
          <p role="alert" className="mt-3 text-label font-medium">
            {error.message}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" disabled={isSaving}>
            儲存
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
