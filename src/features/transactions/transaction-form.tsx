import { type FormEvent, useRef, useState } from 'react'
import {
  api,
  type ApiError,
  type Security,
  toApiError,
  type TransactionType,
  validationError,
} from '@/api'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Field, Textarea } from '@/components/ui/field'
import { FilterGroup } from '@/components/ui/filter-group'
import { closeDialog, openDialog } from '@/dialogs'
import { plainText } from '@/features/stock/note-text'
import { formatNearDate } from '@/features/stock/stock-data'
import { transactionTypeLabels } from '@/lib/labels'
import { refreshData } from '@/lib/use-api'
import {
  analyze,
  changedReason,
  changeType,
  type FieldName,
  type FormContext,
  type FormValues,
  hasFormat,
  isSoldOut,
  newValues,
  reasonsBeforeSale,
  reasonsOf,
  toValues,
} from './form'
import { StockPicker } from './stock-picker'
import type { TransactionData } from './transaction-dialog'
import { TransactionFields } from './transaction-fields'
import { TransactionSummary } from './transaction-summary'

const tabs = [
  { value: 'buy', label: '買進' },
  { value: 'sell', label: '賣出' },
  { value: 'cash_dividend', label: '現金股利' },
  { value: 'other', label: '其他' },
] as const

type Tab = (typeof tabs)[number]['value']

const otherTypes = [
  { type: 'opening', description: '開始使用股記之前就持有的股票' },
  { type: 'stock_dividend', description: '公司配發股票' },
  { type: 'split', description: '股票分割或反分割，總成本不變' },
  { type: 'capital_reduction', description: '股數減少，可能退還現金' },
] as const satisfies { type: TransactionType; description: string }[]

interface TransactionFormProps {
  data: TransactionData
  /** 新增時一開始的類型 */
  transactionType?: TransactionType
  onRemove: () => void
  /** 儲存後這檔股票已全部賣出 */
  onSoldOut: (security: Security) => void
}

export function TransactionForm(props: TransactionFormProps) {
  const { data, transactionType = 'buy', onRemove, onSoldOut } = props
  const { account, editing, transactions, notes } = data
  const [security, setSecurity] = useState(data.security)
  const context: FormContext = { account, security, transactions, editing }
  const [initial] = useState(() =>
    editing
      ? toValues(editing, reasonsOf(editing.id, notes), context)
      : newValues(transactionType, data.today),
  )
  const [values, setValues] = useState(initial)
  const [isChoosing, setIsChoosing] = useState(false)
  const [isSubmitted, setIsSubmitted] = useState(false)
  const [isReminded, setIsReminded] = useState(false)
  const [saveError, setSaveError] = useState<ApiError | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // 連按兩次時畫面還來不及停用按鈕，因此另外記錄
  const isLocked = useRef(false)

  const { type } = values
  const analysis = analyze(values, context)
  const { problem, errors, sharesBefore } = analysis

  function update(changes: Partial<FormValues>) {
    setValues((previous) => ({ ...previous, ...changes }))
    setSaveError(null)
  }

  function choose(next: TransactionType) {
    setIsChoosing(false)
    // 只是看過其他類型又回來，輸入的內容不變
    if (next === type) return
    setValues((previous) => changeType(previous, next, initial))
    setIsSubmitted(false)
    setIsReminded(false)
    setSaveError(null)
  }

  const savedField = saveError?.data.kind === 'validation' ? saveError.data.field : null
  function errorOf(name: FieldName): string | null {
    const key = name === 'shares' || name === 'sharesAfter' ? 'sharesDelta' : name
    if (savedField === key) return saveError?.message ?? null
    if (problem?.field === name) return problem.message
    return (isSubmitted && errors[name]) || null
  }

  // 改過理由才會寫入，因此只在修改時提醒
  const losesFormat =
    editing !== null && editing.type === type && hasFormat(editing.id, notes)
      ? '這則內容有粗體等格式，在這裡修改會變成純文字。要保留格式請到筆記修改。'
      : undefined
  const needsReason =
    type === 'buy' &&
    values.reasons.buy.trim() === '' &&
    // 修改原本就沒有理由的買進時不再提醒
    !(editing?.type === 'buy' && initial.reasons.buy === '')

  async function save(event: FormEvent) {
    event.preventDefault()
    setIsSubmitted(true)
    const { input } = analysis
    if (!input || !security || problem || isLocked.current) return
    if (needsReason && !isReminded) {
      setIsReminded(true)
      return
    }
    isLocked.current = true
    setIsSaving(true)
    try {
      // 未來的交易會立刻算進庫存。開著程式跨日時 `today` 會過期，因此重新讀取
      const { today } = await api.getAppInfo()
      if (input.eventDate > today) throw validationError('invalid', '不可晚於今天', 'eventDate')
      const complete = { ...input, reason: changedReason(values, initial) }
      if (editing) await api.updateTransaction(editing.id, complete)
      else await api.createTransaction(complete)
      refreshData()
      if (isSoldOut(input, context)) onSoldOut(security)
      else closeDialog()
    } catch (cause) {
      setSaveError(toApiError(cause))
      setIsSaving(false)
      isLocked.current = false
    }
  }

  const isOther = !tabs.some(({ value }) => value === type)
  const picker = (
    <StockPicker
      value={security}
      mine={data.mine}
      error={errorOf('securityId')}
      onChange={(next) => {
        setSecurity(next)
        setSaveError(null)
      }}
    />
  )
  return (
    <form onSubmit={save} noValidate>
      <div className="-mt-1 mb-4 -ml-3">
        <FilterGroup
          label="交易類型"
          options={tabs}
          value={isChoosing || isOther ? 'other' : (type as Tab)}
          onChange={(tab) => (tab === 'other' ? setIsChoosing(true) : choose(tab))}
        />
      </div>
      {isChoosing ? (
        <ul className="grid grid-cols-2 gap-2.5">
          {otherTypes.map((other) => (
            <li key={other.type}>
              <button
                type="button"
                onClick={() => choose(other.type)}
                className="w-full rounded-section bg-subtle px-4.5 py-3 text-left hover:bg-selected"
              >
                <span className="block font-bold">{transactionTypeLabels[other.type]}</span>
                <span className="text-label text-muted">{other.description}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_--spacing(66)] items-start gap-6">
          <div className="flex min-w-0 flex-col gap-4">
            {picker}
            {isOther && (
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-bold">{transactionTypeLabels[type]}</h3>
                <Button variant="link" onClick={() => setIsChoosing(true)}>
                  換其他類型
                </Button>
              </div>
            )}
            <TransactionFields
              values={values}
              analysis={analysis}
              account={account}
              today={data.today}
              errorOf={errorOf}
              onChange={update}
            />
            {type === 'sell' && (
              <BuyReasons
                notes={reasonsBeforeSale(values, context, sharesBefore, notes)}
                saleDate={values.eventDate}
              />
            )}
            {(type === 'buy' || type === 'sell') && (
              <Field
                label={type === 'buy' ? '買進理由' : '賣出檢討'}
                hint={losesFormat}
                error={
                  isReminded && needsReason
                    ? '還沒寫下理由，以後會看不到當初的想法。再按一次儲存就不填。'
                    : null
                }
              >
                <Textarea
                  placeholder={type === 'buy' ? '為什麼現在買？' : '和當初想的一樣嗎？'}
                  value={values.reasons[type]}
                  onChange={(event) =>
                    update({ reasons: { ...values.reasons, [type]: event.target.value } })
                  }
                />
              </Field>
            )}
          </div>
          <TransactionSummary type={type} analysis={analysis} />
        </div>
      )}
      {!isChoosing && problem && problem.field === null && (
        <Conflict message={`這樣儲存後，${problem.message}。`} transactionId={problem.conflictId} />
      )}
      {saveError && (savedField === null || savedField === 'type' || savedField === 'reason') && (
        <p role="alert" className="mt-4 font-medium">
          {saveError.message}
        </p>
      )}
      <DialogFooter>
        {editing && (
          <Button variant="link" className="mr-auto" onClick={onRemove}>
            刪除這筆交易
          </Button>
        )}
        <Button variant="outline" onClick={closeDialog}>
          取消
        </Button>
        {!isChoosing && (
          <Button type="submit" disabled={isSaving || problem !== null}>
            儲存
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}

interface ConflictProps {
  message: string
  transactionId: number | null
}

/** 造成衝突的是另一筆交易時，可直接前往修改 */
export function Conflict({ message, transactionId }: ConflictProps) {
  return (
    <div role="alert" className="mt-4 rounded-section border border-line px-4.5 py-3">
      <p className="font-medium">{message}</p>
      {transactionId !== null && (
        <Button
          variant="link"
          className="mt-1"
          onClick={() => openDialog({ name: 'transaction', transactionId })}
        >
          前往這筆交易
        </Button>
      )}
    </div>
  )
}

function BuyReasons({ notes, saleDate }: { notes: TransactionData['notes']; saleDate: string }) {
  if (notes.length === 0) return null
  return (
    <section>
      <h3 className="mb-1 text-label text-muted">當初買進的理由</h3>
      {notes.map((note) => (
        <p key={note.id} className="leading-7 whitespace-pre-wrap">
          <span className="mr-3.5">{formatNearDate(note.noteDate, saleDate)}</span>
          {plainText(note.body)}
        </p>
      ))}
    </section>
  )
}
