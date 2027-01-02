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

export function FeeSettings({ account }: { account: Account }) {
  return (
    <SettingsSection title="手續費與稅" note="只影響之後的試算，已記錄的交易不會改變。">
      <FeeRow
        account={account}
        field="feeDiscount"
        label="手續費折扣"
        description="填 6 代表 6 折，沒有折扣填 10"
        unit="折"
      />
      <FeeRow account={account} field="minFee" label="整股最低手續費" unit="元" />
      <FeeRow account={account} field="minFeeOdd" label="零股最低手續費" unit="元" />
    </SettingsSection>
  )
}

interface FeeRowProps {
  account: Account
  field: FeeField
  label: string
  description?: string
  unit: string
}

/** 離開欄位或按 Enter 時儲存 */
function FeeRow({ account, field, label, description, unit }: FeeRowProps) {
  const id = useId()
  const saved = field === 'feeDiscount' ? toDiscount(account.feeDiscount) : account[field]
  // null 代表沒有在修改，顯示已儲存的設定
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isSaved, setIsSaved] = useState(false)
  const latestDraft = useRef<string | null>(null)

  function change(next: string | null) {
    latestDraft.current = next
    setDraft(next)
    setError(null)
    setIsSaved(false)
  }

  async function save() {
    const text = latestDraft.current
    if (text === null) return
    try {
      const value = parse(field, text)
      await saveField(account.id, field, value)
      refreshData()
      // 儲存期間又修改時，留給下一次儲存
      if (latestDraft.current !== text) return
      latestDraft.current = null
      setDraft(null)
      setError(null)
      setIsSaved(true)
    } catch (cause) {
      if (latestDraft.current === text) setError(toApiError(cause).message)
    }
  }

  // 關閉視窗時游標可能還在欄位裡
  const saveBeforeClose = useEffectEvent(save)
  useEffect(() => api.onBeforeClose(() => saveBeforeClose()), [])

  function onKeyDown(event: KeyboardEvent) {
    // 選字中的按鍵屬於輸入法
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') void save()
    if (event.key === 'Escape') change(null)
  }

  const message = error ?? (isSaved ? '已儲存' : null)
  return (
    <SettingsRow title={<label htmlFor={id}>{label}</label>} description={description}>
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
          aria-describedby={`${id}-message`}
          value={draft ?? saved}
          onChange={(event) => change(event.target.value)}
          onBlur={save}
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
  if (value === null || new Decimal(value).isNegative()) {
    throw validationError('invalid', '請輸入數字，且不可為負數', field)
  }
  if (field !== 'feeDiscount') return value
  // 65 折要填 6.5
  if (new Decimal(value).greaterThan(10)) {
    throw validationError('invalid', '請填 0 到 10，例如 65 折填 6.5', field)
  }
  return new Decimal(value).dividedBy(10).toFixed()
}
