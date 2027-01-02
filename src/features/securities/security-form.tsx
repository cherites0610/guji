import { type FormEvent, type ReactNode, useRef, useState } from 'react'
import {
  api,
  type ApiError,
  type Market,
  type Security,
  type SecurityType,
  toApiError,
} from '@/api'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Field, Input } from '@/components/ui/field'
import { FilterGroup } from '@/components/ui/filter-group'
import { closeDialog } from '@/dialogs'
import { marketLabels, securityTypeLabels } from '@/lib/labels'
import { refreshData } from '@/lib/use-api'

interface SecurityFormProps {
  /** 要修改的股票，null 代表新增 */
  security: Security | null
  onSaved: (security: Security) => void
}

const toOptions = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }))

const markets = toOptions(marketLabels)
const types = toOptions(securityTypeLabels)

export function SecurityForm({ security, onSaved }: SecurityFormProps) {
  const [market, setMarket] = useState<Market>('TWSE')
  const [type, setType] = useState<SecurityType>(security?.type ?? 'stock')
  const [symbol, setSymbol] = useState('')
  const [name, setName] = useState(security?.name ?? '')
  const [error, setError] = useState<ApiError | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // 連按兩次時畫面還來不及停用按鈕，因此另外記錄
  const isLocked = useRef(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (isLocked.current) return
    isLocked.current = true
    setIsSaving(true)
    try {
      const saved = security
        ? await api.updateSecurity(security.id, { name, type })
        : await api.createSecurity({ market, symbol: normalizeSymbol(symbol), name, type })
      refreshData()
      onSaved(saved)
    } catch (cause) {
      setError(toApiError(cause))
      setIsSaving(false)
      isLocked.current = false
    }
  }

  const field = error?.data.kind === 'validation' ? error.data.field : null
  const errorOf = (key: string) => (field === key ? error?.message : null)
  const nameField = (
    <Field label="名稱" error={errorOf('name')}>
      <Input
        value={name}
        onChange={(event) => {
          setName(event.target.value)
          setError(null)
        }}
      />
    </Field>
  )
  const typeField = (
    <Choice label="類型">
      <FilterGroup label="類型" options={types} value={type} onChange={setType} />
    </Choice>
  )
  return (
    <form onSubmit={save} noValidate>
      {security && (
        <p className="mb-4 text-muted">
          {marketLabels[security.market]} {security.symbol}
        </p>
      )}
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-4">
        {security ? (
          <>
            {nameField}
            {typeField}
          </>
        ) : (
          <>
            <Choice label="市場">
              <FilterGroup
                label="市場"
                options={markets}
                value={market}
                onChange={(next) => {
                  setMarket(next)
                  setError(null)
                }}
              />
            </Choice>
            {typeField}
            <Field label="代號" error={errorOf('symbol')}>
              <Input
                autoComplete="off"
                value={symbol}
                onChange={(event) => {
                  setSymbol(event.target.value)
                  setError(null)
                }}
              />
            </Field>
            {nameField}
          </>
        )}
      </div>
      <p className="mt-3 text-label text-muted">
        {security
          ? '類型只影響之後的試算，已記錄的交易不變。官方清單中的股票，名稱會在更新時改回官方名稱。'
          : '類型用來試算證交稅。槓桿型、反向型的債券 ETF 請選 ETF。'}
      </p>
      {error && field !== 'symbol' && field !== 'name' && (
        <p role="alert" className="mt-4 font-medium">
          {error.message}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={closeDialog}>
          取消
        </Button>
        <Button type="submit" disabled={isSaving}>
          {security ? '儲存' : '新增'}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** 官方代號都是半形大寫，寫法不同會被當成另一檔股票 */
const normalizeSymbol = (symbol: string) => symbol.normalize('NFKC').toUpperCase()

/** 與 `Field` 相同的外觀；按鈕群組已有自己的名稱，不需要再關聯 */
function Choice({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p aria-hidden className="text-label text-muted">
        {label}
      </p>
      {children}
    </div>
  )
}
