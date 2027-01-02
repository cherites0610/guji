import type { ReactNode } from 'react'
import type { Account, IsoDate } from '@/api'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/field'
import { Exact } from '@/domain/exact'
import { formatDecimal } from '@/lib/format'
import type { Analysis, FieldName, FormValues } from './form'

interface TransactionFieldsProps {
  values: FormValues
  analysis: Analysis
  account: Account
  today: IsoDate
  errorOf: (name: FieldName) => string | null
  onChange: (changes: Partial<FormValues>) => void
}

/** 可以試算、也可以手動修改的欄位 */
type EstimatedName = 'amount' | 'fee' | 'tax'

/** 依交易類型顯示不同的欄位 */
export function TransactionFields(props: TransactionFieldsProps) {
  const { values, analysis, account, today, errorOf, onChange } = props
  const { sharesBefore, estimate } = analysis
  const { type } = values

  const date = (label: string, name: 'eventDate' | 'payDate' = 'eventDate') => (
    <Field label={label} error={errorOf(name)}>
      <Input
        type="date"
        max={name === 'eventDate' ? today : undefined}
        value={values[name]}
        onChange={(event) => onChange({ [name]: event.target.value })}
      />
    </Field>
  )
  const number = (
    label: string,
    name: Exclude<FieldName, 'eventDate' | 'payDate' | 'securityId'>,
    isInteger = false,
  ) => (
    <Field label={label} error={errorOf(name)}>
      <Input
        inputMode={isInteger ? 'numeric' : 'decimal'}
        autoComplete="off"
        value={values[name] ?? estimate[name as EstimatedName]}
        onChange={(event) => onChange({ [name]: event.target.value })}
      />
    </Field>
  )
  const estimated = (names: Partial<Record<EstimatedName, string>>, hint: string) => (
    <EstimateHint names={names} hint={hint} values={values} onChange={onChange} />
  )
  const held = `庫存 ${formatShares(sharesBefore)}`

  switch (type) {
    case 'buy':
    case 'sell':
      return (
        <Columns
          hint={estimated(
            type === 'buy' ? { fee: '手續費' } : { fee: '手續費', tax: '證交稅' },
            `${describeDiscount(account)}，可依對帳單修改。`,
          )}
        >
          {date('成交日')}
          {number(type === 'sell' ? `股數，${held}` : '股數', 'shares', true)}
          {number('成交單價', 'price')}
          {number('手續費', 'fee')}
          {type === 'sell' && number('證交稅', 'tax')}
        </Columns>
      )
    case 'opening':
      return (
        <Columns hint="總成本包含當初的手續費。日期必須早於這檔股票的其他交易。">
          {date('日期')}
          {number('股數', 'shares', true)}
          {number('總成本', 'amount')}
        </Columns>
      )
    case 'cash_dividend':
      return (
        <Columns
          hint={estimated(
            { amount: '股利總額' },
            `股利總額以除息前${held} 股試算。沒有匯費或補充保費就填 0。`,
          )}
        >
          {date('除息日')}
          {date('發放日（可不填）', 'payDate')}
          {number('每股股利（可不填）', 'perShare')}
          {number('股利總額', 'amount')}
          {number('匯費', 'fee')}
          {number('健保補充保費', 'nhiPremium')}
        </Columns>
      )
    case 'stock_dividend':
      return (
        <Columns hint={`除權前${held} 股。每股配 0.5 元股票股利時，1,000 股會配發 50 股。`}>
          {date('除權日')}
          {date('發放日（可不填）', 'payDate')}
          {number('配發股數', 'shares', true)}
          {number('每股股票股利（可不填）', 'perShare')}
          {number('不足一股折發的現金', 'amount')}
          {number('匯費', 'fee')}
          {number('健保補充保費', 'nhiPremium')}
        </Columns>
      )
    case 'split':
    case 'capital_reduction': {
      const isSplit = type === 'split'
      const before = sharesBefore || 1000
      const example = `1 股拆成 4 股時，${formatShares(before)} 股會變成 ${formatShares(before * 4)} 股。`
      return (
        <Columns
          hint={
            isSplit
              ? `${example}反分割就填較少的股數。`
              : '彌補虧損的減資沒有退還現金，填 0。'
          }
        >
          {date('恢復買賣日')}
          <Field label={isSplit ? '分割前股數' : '減資前股數'}>
            <Input readOnly value={sharesBefore} />
          </Field>
          {number(isSplit ? '分割後股數' : '減資後股數', 'sharesAfter', true)}
          {number(isSplit ? '不足一股折發的現金' : '退還的現金', 'amount')}
        </Columns>
      )
    }
  }
}

const formatShares = (shares: number) => formatDecimal(String(shares))

function Columns({ hint, children }: { hint: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-4">{children}</div>
      <p className="mt-2 text-label text-muted">{hint}</p>
    </div>
  )
}

function describeDiscount({ feeDiscount }: Account) {
  const discount = new Exact(feeDiscount)
  return discount.equals(1) ? '依手續費率試算' : `依手續費 ${discount.times(10).toFixed()} 折試算`
}

interface EstimateHintProps extends Pick<TransactionFieldsProps, 'values' | 'onChange'> {
  names: Partial<Record<EstimatedName, string>>
  hint: string
}

/** 標示哪些欄位手動改過，並可重新試算 */
function EstimateHint({ names, hint, values, onChange }: EstimateHintProps) {
  const changed = (Object.keys(names) as EstimatedName[]).filter((name) => values[name] !== null)
  if (changed.length === 0) return hint
  return (
    <>
      {changed.map((name) => names[name]).join('與')}已手動修改，不會自動更新。
      <Button
        variant="link"
        onClick={() => onChange(Object.fromEntries(changed.map((name) => [name, null])))}
      >
        重新試算
      </Button>
    </>
  )
}
