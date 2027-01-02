import { Decimal } from 'decimal.js'
import { type KeyboardEvent, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { type Account, api, toApiError, validationError } from '@/api'
import { Input } from '@/components/ui/field'
import { parseDecimal } from '@/features/transactions/form'
import { refreshData } from '@/lib/use-api'
import { toDiscount } from './discount'
import { SettingsRow, SettingsSection } from './settings-section'

type FeeField = 'feeDiscount' | 'minFee' | 'minFeeOdd'

/** 一次只存一個欄位；依序讀取最新設定再寫入，連續修改時才不會互相蓋掉 */
let queue = Promise.resolve()
function saveField(accountId: number, field: FeeField, value: string) {
  const saving = queue.then(async () => {
    const account = (await api.listAccounts()).find((item) => item.id === accountId)
    if (!account) throw validationError('not_found', '沒有可以設定的帳戶')
    const { feeRate, feeDiscount, minFee, minFeeOdd } = account
    await api.updateAccount(accountId, {
      feeRate,
      feeDiscount,
      minFee,
      minFeeOdd,
      [field]: value,
    })
  })
  queue = saving.catch(() => {})
  return saving
}

interface FeeSettingsProps {
  account: Account
  /** 還原備份的次數，改變時捨棄還沒存的輸入，以免寫進還原後的資料 */
  restoreCount: number
}

export function FeeSettings({ account, restoreCount }: FeeSettingsProps) {
  const shared = { account, restoreCount }
  return (
    <SettingsSection title="手續費與稅" note="只影響之後的試算，已記錄的交易不會改變。">
      <FeeRow
        {...shared}
        field="feeDiscount"
        label="手續費折扣"
        description="填 6 代表 6 折，沒有折扣填 10"
        unit="折"
      />
      <FeeRow {...shared} field="minFee" label="整股最低手續費" unit="元" />
      <FeeRow {...shared} field="minFeeOdd" label="零股最低手續費" unit="元" />
    </SettingsSection>
  )
}

interface FeeRowProps extends FeeSettingsProps {
  field: FeeField
  label: string
  description?: string
  unit: string
}

/** `draft` 為 null 時顯示已儲存的設定 */
const blank: { draft: string | null; error: string | null; isSaved: boolean } = {
  draft: null,
  error: null,
  isSaved: false,
}

/** 離開欄位或按 Enter 時儲存 */
function FeeRow({ account, restoreCount, field, label, description, unit }: FeeRowProps) {
  const id = useId()
  const saved = field === 'feeDiscount' ? toDiscount(account.feeDiscount) : account[field]
  const [form, setForm] = useState({ ...blank, restoreCount })
  const { draft, error, isSaved } = form.restoreCount === restoreCount ? form : blank
  /** 還沒存的輸入，沒有則為 null */
  const unsaved = useRef<{ text: string; restoreCount: number } | null>(null)

  function change(next: string | null) {
    unsaved.current = next === null ? null : { text: next, restoreCount }
    setForm({ ...blank, draft: next, restoreCount })
  }

  /** 失敗時顯示原因並拋出錯誤 */
  async function save() {
    const input = unsaved.current
    if (input?.restoreCount !== restoreCount) return
    try {
      const value = parse(field, input.text)
      await saveField(account.id, field, value)
      refreshData()
      // 儲存期間又修改時，留給下一次儲存
      if (unsaved.current !== input) return
      unsaved.current = null
      // 重新讀取完成前也顯示新的設定
      const next = field === 'feeDiscount' ? toDiscount(value) : value
      setForm({ draft: next, error: null, isSaved: true, restoreCount })
    } catch (cause) {
      if (unsaved.current === input) {
        setForm({ ...blank, draft: input.text, error: toApiError(cause).message, restoreCount })
      }
      throw cause
    }
  }
  const trySave = () => save().catch(() => {})

  // 關閉視窗時游標可能還在欄位裡
  const saveBeforeClose = useEffectEvent(save)
  const saveBeforeLeave = useEffectEvent(trySave)
  useEffect(() => {
    const unsubscribe = api.onBeforeClose(() => saveBeforeClose())
    return () => {
      unsubscribe()
      // 用快速鍵換頁時不會觸發離開欄位
      void saveBeforeLeave()
    }
  }, [])

  function onKeyDown(event: KeyboardEvent) {
    // 選字中的按鍵屬於輸入法
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') void trySave()
    if (event.key === 'Escape') change(null)
  }

  const message = error ?? (isSaved ? '已儲存' : null)
  return (
    <SettingsRow
      title={<label htmlFor={id}>{label}</label>}
      description={description && <span id={`${id}-description`}>{description}</span>}
    >
      <div className="flex items-center gap-2">
        <output
          id={`${id}-message`}
          className={error ? 'text-label font-medium' : 'text-label text-muted'}
        >
          {message}
        </output>
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-description ${id}-message`}
          value={draft ?? saved}
          onChange={(event) => change(event.target.value)}
          onBlur={trySave}
          onKeyDown={onKeyDown}
          className="h-9.5 w-19 text-right"
        />
        {unit}
      </div>
    </SettingsRow>
  )
}

function parse(field: FeeField, text: string) {
  const value = parseDecimal(text)
  if (value === null) {
    throw validationError('invalid', '請輸入數字，且不可為負數', field)
  }
  if (field !== 'feeDiscount') return value
  // 65 折要填 6.5
  if (new Decimal(value).greaterThan(10)) {
    throw validationError('invalid', '請填 0 到 10，例如 65 折填 6.5', field)
  }
  return new Decimal(value).dividedBy(10).toFixed()
}
