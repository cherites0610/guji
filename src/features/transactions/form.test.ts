import { describe, expect, it } from 'vitest'
import type { Account, Note, Security, Transaction } from '@/api'
import {
  analyze,
  analyzeRemoval,
  changedReason,
  changeType,
  type FormContext,
  type FormValues,
  isSoldOut,
  newValues,
  parseDecimal,
  parseShares,
  reasonsBeforeSale,
  toValues,
} from './form'

const account: Account = {
  id: 1,
  name: '測試帳戶',
  currency: 'TWD',
  feeRate: '0.001425',
  feeDiscount: '0.6',
  minFee: '20',
  minFeeOdd: '1',
}
const security: Security = {
  id: 1,
  market: 'TWSE',
  symbol: '2330',
  name: '台積電',
  type: 'stock',
  currency: 'TWD',
  isActive: true,
}
const blank = {
  accountId: 1,
  securityId: 1,
  seq: 2,
  price: null,
  fee: '0',
  tax: '0',
  nhiPremium: '0',
  perShare: null,
  payDate: null,
}
const buy: Transaction = {
  ...blank,
  id: 1,
  type: 'buy',
  eventDate: '2026-04-09',
  sharesDelta: 1000,
  price: '578',
  amount: '578000',
  fee: '494',
}
const sell: Transaction = {
  ...blank,
  id: 2,
  type: 'sell',
  eventDate: '2026-10-21',
  sharesDelta: -400,
  price: '660',
  amount: '264000',
  fee: '225',
  tax: '792',
}

const contextOf = (
  transactions: Transaction[],
  editing: Transaction | null = null,
): FormContext => ({ account, security, transactions, editing })

const valuesOf = (type: Transaction['type'], changes: Partial<FormValues> = {}): FormValues => ({
  ...newValues(type, '2026-12-31'),
  ...changes,
})

const show = (holding: ReturnType<typeof analyze>['after']) =>
  holding && {
    shares: holding.shares,
    average: holding.average?.toFixed(2) ?? null,
    realized: holding.realized.toFixed(0),
    dividends: holding.dividends.toFixed(0),
  }

it('數字接受全形與千分位，股數必須是整數', () => {
  expect(['1,000', '６４８．５', ' .5 ', '5.', '007'].map(parseDecimal)).toEqual([
    '1000',
    '648.5',
    '0.5',
    '5',
    '7',
  ])
  expect(['', '-1', '1e3', 'abc', '1.2.3'].map(parseDecimal)).toEqual(Array(5).fill(null))
  expect(['1,000', '1.0', '1.5', '9007199254740993'].map(parseShares)).toEqual([
    1000,
    1,
    null,
    null,
  ])
})

describe('每種類型的內容與記錄之後', () => {
  const cases: [string, Transaction[], FormValues, object, object][] = [
    [
      '買進',
      [buy],
      valuesOf('buy', { shares: '1,000', price: '600' }),
      { sharesDelta: 1000, price: '600', amount: '600000', fee: '513', tax: '0' },
      { shares: 2000, average: '589.50', realized: '0', dividends: '0' },
    ],
    [
      '賣出',
      [buy],
      valuesOf('sell', { shares: '400', price: '660', eventDate: '2026-10-21' }),
      { sharesDelta: -400, price: '660', amount: '264000', fee: '225', tax: '792' },
      { shares: 600, average: '578.49', realized: '31585', dividends: '0' },
    ],
    [
      '期初庫存',
      [],
      valuesOf('opening', { shares: '3000', amount: '180,029' }),
      { sharesDelta: 3000, price: null, amount: '180029' },
      { shares: 3000, average: '60.01', realized: '0', dividends: '0' },
    ],
    [
      '現金股利',
      [buy],
      valuesOf('cash_dividend', { perShare: '5', fee: '10', payDate: '2027-01-20' }),
      { sharesDelta: 0, amount: '5000', fee: '10', perShare: '5', payDate: '2027-01-20' },
      { shares: 1000, average: '578.49', realized: '0', dividends: '4990' },
    ],
    [
      '股票股利',
      [buy],
      valuesOf('stock_dividend', { shares: '50', amount: '8' }),
      { sharesDelta: 50, amount: '8', perShare: null, payDate: null },
      { shares: 1050, average: '550.95', realized: '0', dividends: '8' },
    ],
    [
      '分割',
      [buy],
      valuesOf('split', { sharesAfter: '4000' }),
      { sharesDelta: 3000, amount: '0' },
      { shares: 4000, average: '144.62', realized: '0', dividends: '0' },
    ],
    [
      '減資',
      [buy],
      valuesOf('capital_reduction', { sharesAfter: '900', amount: '1000' }),
      { sharesDelta: -100, amount: '1000' },
      { shares: 900, average: '641.66', realized: '0', dividends: '0' },
    ],
  ]
  it.each(cases)('%s', (_name, transactions, values, input, after) => {
    const result = analyze(values, contextOf(transactions))
    expect(result.errors).toEqual({})
    expect(result.problem).toBeNull()
    expect(result.input).toMatchObject(input)
    expect(show(result.after)).toEqual(after)
  })

  it.each(cases)('%s：重新開啟後內容不變', (_name, transactions, values) => {
    const { input } = analyze(values, contextOf(transactions))
    if (!input) throw new Error('內容不完整')
    const saved = { ...input, id: 9, seq: 1 }
    const context = contextOf([...transactions, saved], saved)
    const reopened = toValues(saved, { buy: '', sell: '' }, context)
    expect(analyze(reopened, context).input).toEqual(input)
  })
})

it('手動改過的費用不被試算蓋掉，設回 null 才重新試算', () => {
  const values = valuesOf('sell', { shares: '400', price: '660', fee: '100' })
  const context = contextOf([buy])
  expect(analyze(values, context).input).toMatchObject({ fee: '100', tax: '792' })
  const changed = { ...values, shares: '200' }
  expect(analyze(changed, context).input).toMatchObject({ fee: '100', tax: '396' })
  expect(analyze({ ...changed, fee: null }, context).input).toMatchObject({ fee: '112' })
  expect(analyze({ ...changed, fee: '' }, context).errors).toEqual({ fee: '請輸入數字' })
})

it('開啟已記錄的交易時，只有與試算不同的費用視為手動修改', () => {
  const recorded = { ...sell, fee: '200' }
  const values = toValues(recorded, { buy: '', sell: '' }, contextOf([buy, recorded], recorded))
  expect(values).toMatchObject({ shares: '400', fee: '200', tax: null, amount: null })
})

it('切換類型時捨棄手動修改的數字，切回原本的類型則還原', () => {
  const initial = valuesOf('sell', { fee: '200' })
  const buying = changeType(initial, 'buy', initial)
  expect(buying.fee).toBeNull()
  expect(changeType(buying, 'sell', initial).fee).toBe('200')
})

it('缺少或不合理的欄位', () => {
  const errorsOf = (values: FormValues, transactions = [buy]) =>
    Object.keys(analyze(values, contextOf(transactions)).errors)
  expect(errorsOf(valuesOf('buy', { eventDate: '' }))).toEqual(['eventDate', 'shares', 'price'])
  expect(errorsOf(valuesOf('buy', { shares: '0', price: '0' }))).toEqual(['shares', 'price'])
  expect(errorsOf(valuesOf('opening', { shares: '10' }), [])).toEqual(['amount'])
  expect(errorsOf(valuesOf('cash_dividend'))).toEqual(['amount'])
  expect(errorsOf(valuesOf('split', { sharesAfter: '1000' }))).toEqual(['sharesAfter'])
  expect(errorsOf(valuesOf('capital_reduction', { sharesAfter: '1200' }))).toEqual(['sharesAfter'])
  expect(errorsOf(valuesOf('split', { sharesAfter: '10' }), [])).toEqual(['sharesAfter'])
  const unselected = { ...contextOf([buy]), security: null }
  expect(analyze(valuesOf('cash_dividend', { amount: '1' }), unselected).errors).toEqual({
    securityId: '請選擇股票',
  })
})

describe('賣超', () => {
  it('這筆賣太多時標示在股數欄', () => {
    const { problem, after } = analyze(
      valuesOf('sell', { shares: '601', price: '600' }),
      contextOf([buy, sell]),
    )
    expect(problem).toEqual({
      message: '2026/12/31 賣出 601 股時，庫存只有 600 股',
      field: 'shares',
      conflictId: null,
    })
    expect(after).toBeNull()
  })

  it('修改買進使之後的賣出不成立時，指出是哪一筆', () => {
    const context = contextOf([buy, sell], buy)
    const values = { ...toValues(buy, { buy: '', sell: '' }, context), shares: '300' }
    expect(analyze(values, context).problem).toMatchObject({ field: null, conflictId: sell.id })
  })

  it('換成另一檔股票時，也檢查原本那檔', () => {
    const context = contextOf([buy, sell], buy)
    const values = toValues(buy, { buy: '', sell: '' }, context)
    const moved = { ...context, security: { ...security, id: 2 } }
    expect(analyze(values, moved).problem?.conflictId).toBe(sell.id)
  })
})

it('把分割改到之後的賣出後面時，指出賣超的是哪一筆', () => {
  const split: Transaction = {
    ...blank,
    id: 3,
    type: 'split',
    eventDate: '2026-05-01',
    sharesDelta: 3000,
    amount: '0',
  }
  const sale = { ...sell, sharesDelta: -3000 }
  const context = contextOf([buy, split, sale], split)
  const values = toValues(split, { buy: '', sell: '' }, context)
  expect(values.sharesAfter).toBe('4000')
  const moved = analyze({ ...values, eventDate: '2026-12-01' }, context)
  expect(moved.problem).toMatchObject({ field: null, conflictId: sale.id })
})

it('同一天除權又除息時，現金股利以除權前的股數試算', () => {
  const stock: Transaction = {
    ...blank,
    id: 3,
    type: 'stock_dividend',
    eventDate: '2026-07-01',
    sharesDelta: 50,
    amount: '0',
  }
  const values = valuesOf('cash_dividend', { eventDate: '2026-07-01', perShare: '5' })
  expect(analyze(values, contextOf([buy, stock])).estimate.amount).toBe('5000')
  expect(
    analyze({ ...values, eventDate: '2026-07-02' }, contextOf([buy, stock])).estimate.amount,
  ).toBe('5250')
})

it('刪除前後的變化', () => {
  const { before, after, problem } = analyzeRemoval([buy, sell], sell)
  expect(problem).toBeNull()
  expect(show(before)).toMatchObject({ shares: 600, average: '578.49', realized: '31585' })
  expect(show(after)).toMatchObject({ shares: 1000, average: '578.49', realized: '0' })
  expect(analyzeRemoval([buy], buy).after).toMatchObject({ shares: 0, average: null })
  expect(analyzeRemoval([buy, sell], buy).problem?.conflictId).toBe(sell.id)
})

it('所有帳戶都賣完才算全部賣出；修改原本就賣完的交易不再詢問', () => {
  const rest = { ...sell, sharesDelta: -1000 }
  expect(isSoldOut(rest, contextOf([buy]))).toBe(true)
  expect(isSoldOut(sell, contextOf([buy]))).toBe(false)
  expect(isSoldOut(rest, contextOf([buy, { ...buy, id: 3, accountId: 2 }]))).toBe(false)
  expect(isSoldOut(rest, contextOf([buy, rest], rest))).toBe(false)
  expect(isSoldOut(rest, contextOf([buy, sell], sell))).toBe(true)
})

it('沒有改過的理由不寫入，改成空白則刪除', () => {
  const initial = valuesOf('buy', { reasons: { buy: '便宜', sell: '' } })
  const change = (text: string) => ({ ...initial, reasons: { buy: text, sell: '' } })
  expect(changedReason(change(' 便宜 '), initial)).toBeUndefined()
  expect(changedReason(change(''), initial)).toBe('')
  expect(changedReason(change('> 700 就賣'), initial)).toBe('\\> 700 就賣')
  expect(changedReason({ ...initial, type: 'split' }, initial)).toBeUndefined()
})

const noteOf = ({ id, eventDate }: Transaction): Note => ({
  id,
  securityId: 1,
  transactionId: id,
  type: 'buy_reason',
  title: '',
  body: '理由',
  noteDate: eventDate,
  tags: [],
  updatedAt: '',
})

it('賣出時列出成交日之前的買進理由', () => {
  const later = { ...buy, id: 3, eventDate: '2026-11-01' }
  const context = contextOf([buy, later])
  const reasonsOn = (eventDate: string) =>
    reasonsBeforeSale(valuesOf('sell', { eventDate }), context, 1000, [buy, later].map(noteOf)).map(
      (note) => note.id,
    )
  expect(reasonsOn('2026-10-21')).toEqual([1])
  expect(reasonsOn('2026-12-31')).toEqual([1, 3])
})
