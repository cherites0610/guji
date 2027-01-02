import { type FormEvent, useRef, useState } from 'react'
import { api, type ApiError, type LatestPrice, toApiError, validationError } from '@/api'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Field, Input, Textarea } from '@/components/ui/field'
import { closeDialog } from '@/dialogs'
import { parseDecimal } from '@/features/transactions/form'
import { StockPicker } from '@/features/transactions/stock-picker'
import { formatDate } from '@/lib/format'
import { refreshData, useApi } from '@/lib/use-api'
import type { WatchData } from './watch-dialog'

interface WatchFormProps {
  data: WatchData
  onEnd: () => void
}

const fieldNames = ['securityId', 'addedDate', 'priceAtAdd', 'targetPrice', 'nextReviewDate']

export function WatchForm({ data, onEnd }: WatchFormProps) {
  const { editing, mine, today } = data
  const [security, setSecurity] = useState(data.security)
  const [values, setValues] = useState({
    addedDate: editing?.addedDate ?? today,
    /** null 代表還沒改過，使用自動帶入的收盤價 */
    priceAtAdd: editing ? (editing.priceAtAdd ?? '') : null,
    targetPrice: editing?.targetPrice ?? '',
    nextReviewDate: editing?.nextReviewDate ?? '',
    reason: editing?.reason ?? '',
  })
  const [error, setError] = useState<ApiError | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // 連按兩次時畫面還來不及停用按鈕，因此另外記錄
  const isLocked = useRef(false)

  const securityId = security?.id
  const latest = useApi(`watch-price-${securityId}`, async () => {
    const prices = securityId === undefined ? [] : await api.listLatestPrices([securityId])
    return prices[0] ?? null
  })
  const suggested = suggestPrice(latest.data, values.addedDate)
  const isAutomatic = values.priceAtAdd === null
  const priceAtAdd = values.priceAtAdd ?? suggested?.close ?? ''
  const isLoadingPrice = isAutomatic && latest.data === undefined && !latest.error
  const fallbackHint = latest.error ? '讀不到收盤價，可以自己填' : '沒有這天的收盤價，可以自己填'
  const priceHint = suggested ? `${formatDate(suggested.date)} 收盤價` : fallbackHint

  function update(changes: Partial<typeof values>) {
    setValues((previous) => ({ ...previous, ...changes }))
    setError(null)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (isLocked.current) return
    isLocked.current = true
    setIsSaving(true)
    try {
      if (!security) throw validationError('invalid', '請選擇股票', 'securityId')
      const { addedDate, nextReviewDate, reason } = values
      checkYear(addedDate, 'addedDate')
      checkYear(nextReviewDate, 'nextReviewDate')
      // 開著程式跨日時開啟時的日期會過期，因此重新讀取
      if (addedDate > (await api.getAppInfo()).today) {
        throw validationError('invalid', '不可晚於今天', 'addedDate')
      }
      if (editing?.endedDate && addedDate > editing.endedDate) {
        const ended = formatDate(editing.endedDate)
        throw validationError('invalid', `不可晚於結束日 ${ended}`, 'addedDate')
      }
      const input = {
        securityId: security.id,
        addedDate,
        priceAtAdd: toPrice(priceAtAdd, 'priceAtAdd'),
        targetPrice: toPrice(values.targetPrice, 'targetPrice'),
        nextReviewDate: nextReviewDate || null,
        reason: reason.trim(),
      }
      if (editing) await api.updateWatchEntry(editing.id, input)
      else await api.createWatchEntry(input)
      refreshData()
      closeDialog()
    } catch (cause) {
      setError(toApiError(cause))
      setIsSaving(false)
      isLocked.current = false
    }
  }

  const field = error?.data.kind === 'validation' ? error.data.field : null
  const errorOf = (name: string) => (field === name ? error?.message : null)
  // 已經指定股票時沒有股票欄位
  const isShownInField =
    field !== null && fieldNames.includes(field) && !(field === 'securityId' && data.security)
  return (
    <form onSubmit={save} noValidate>
      <div className="flex flex-col gap-4">
        {data.security ? (
          <p>
            {data.security.name} <span className="text-muted">{data.security.symbol}</span>
            {editing?.endedDate && (
              <span className="text-muted">，已於 {formatDate(editing.endedDate)} 結束</span>
            )}
          </p>
        ) : (
          <StockPicker
            value={security}
            mine={mine}
            error={errorOf('securityId')}
            onChange={(next) => {
              setSecurity(next)
              // 填好的股價屬於前一檔股票
              update({ priceAtAdd: null })
            }}
          />
        )}
        <div className="grid grid-cols-2 items-start gap-x-3 gap-y-4">
          <Field label="加入日" error={errorOf('addedDate')}>
            <Input
              type="date"
              value={values.addedDate}
              max={today}
              onChange={(event) => update({ addedDate: event.target.value })}
            />
          </Field>
          <Field
            label="加入時股價"
            hint={isAutomatic && security && !isLoadingPrice && priceHint}
            error={errorOf('priceAtAdd')}
          >
            <Input
              inputMode="decimal"
              value={priceAtAdd}
              onChange={(event) => update({ priceAtAdd: event.target.value })}
            />
          </Field>
          <Field label="目標價" error={errorOf('targetPrice')}>
            <Input
              inputMode="decimal"
              value={values.targetPrice}
              onChange={(event) => update({ targetPrice: event.target.value })}
            />
          </Field>
          <Field label="下次檢視日" error={errorOf('nextReviewDate')}>
            <Input
              type="date"
              value={values.nextReviewDate}
              onChange={(event) => update({ nextReviewDate: event.target.value })}
            />
          </Field>
        </div>
        <Field label="觀察原因">
          <Textarea
            placeholder="為什麼觀察？在等什麼？"
            value={values.reason}
            onChange={(event) => update({ reason: event.target.value })}
          />
        </Field>
      </div>
      {error && !isShownInField && (
        <p role="alert" className="mt-4 font-medium">
          {error.message}
        </p>
      )}
      <DialogFooter>
        {editing && !editing.endedDate && (
          <Button variant="link" className="mr-auto" onClick={onEnd}>
            結束觀察
          </Button>
        )}
        <Button variant="outline" onClick={closeDialog}>
          取消
        </Button>
        <Button type="submit" disabled={isSaving || isLoadingPrice}>
          {editing ? '儲存' : '加入'}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** 補記過去的觀察時，最近的收盤價不是當時的股價，因此不帶入 */
function suggestPrice(price: LatestPrice | null | undefined, addedDate: string) {
  return price && price.date <= addedDate ? price : null
}

/** 年份只輸入後兩碼時會變成西元 26 年 */
function checkYear(date: string, field: string) {
  if (date && date < '1900') throw validationError('invalid', '日期不正確', field)
}

function toPrice(text: string, field: string) {
  if (text.trim() === '') return null
  const value = parseDecimal(text)
  if (value === null) throw validationError('invalid', '請輸入數字', field)
  return value
}
