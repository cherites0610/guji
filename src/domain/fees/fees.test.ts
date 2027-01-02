import { describe, expect, it } from 'vitest'
import type { AccountInput } from '@/api'
import { estimateTrade, netAmount, type Trade } from '.'

/** 標準答案未註明時的條件：6 折、整股最低 20 元、零股最低 1 元 */
const account: AccountInput = {
  feeRate: '0.001425',
  feeDiscount: '0.6',
  minFee: '20',
  minFeeOdd: '1',
}

const trade: Trade = {
  side: 'sell',
  securityType: 'stock',
  date: '2027-01-04',
  price: '50',
  shares: 1000,
}

const estimate = (change: Partial<Trade>, settings: Partial<AccountInput> = {}) =>
  estimateTrade({ ...trade, ...change }, { ...account, ...settings })

describe('G01 手續費與證交稅', () => {
  it.each([
    ['G01-1', '50', 1000, '1', '50000', '71', '150', '50'],
    ['G01-2', '648', 300, '0.6', '194400', '166', '583', '194'],
    ['G01-3', '63.85', 1000, '0.6', '63850', '54', '191', '63'],
    ['G01-4', '12', 1000, '0.6', '12000', '20', '36', '12'],
    ['G01-5', '648', 10, '0.6', '6480', '5', '19', '6'],
    ['G01-6', '100', 1, '0.6', '100', '1', '0', '0'],
    ['G01-7', '45.35', 7, '0.6', '317', '1', '0', '0'],
  ])('%s', (_id, price, shares, feeDiscount, amount, fee, stockTax, etfTax) => {
    const input = { price, shares }
    expect(estimate(input, { feeDiscount })).toEqual({ amount, fee, tax: stockTax })
    expect(estimate({ ...input, securityType: 'etf' }, { feeDiscount }).tax).toBe(etfTax)
    expect(estimate({ ...input, side: 'buy' }, { feeDiscount })).toEqual({ amount, fee, tax: '0' })
  })
})

describe('其他案例的費用', () => {
  it.each<[string, Partial<Trade>, string, string, string]>([
    ['G02 買進 1,000 股', { side: 'buy', price: '578' }, '578000', '494', '0'],
    ['G02 買進 200 股', { side: 'buy', price: '605', shares: 200 }, '121000', '103', '0'],
    ['G02 賣出 400 股', { price: '660', shares: 400 }, '264000', '225', '792'],
    ['G03', { price: '124.5' }, '124500', '106', '373'],
    ['G04 買進', { side: 'buy', price: '100', shares: 3 }, '300', '1', '0'],
    ['G04 賣出', { price: '110', shares: 1 }, '110', '1', '0'],
    ['G05 買進', { side: 'buy' }, '50000', '42', '0'],
    ['G05 賣出', { price: '55' }, '55000', '47', '165'],
    ['G05 再買', { side: 'buy', price: '60' }, '60000', '51', '0'],
    ['G06 買進', { side: 'buy', price: '60', shares: 3000 }, '180000', '153', '0'],
    ['G06 賣出', { securityType: 'etf', price: '63.85' }, '63850', '54', '63'],
    ['G07 買進', { side: 'buy', price: '30', shares: 10_000 }, '300000', '256', '0'],
    ['G09 賣出', { price: '55', shares: 1100 }, '60500', '51', '181'],
    ['G14 賣出', { price: '60', shares: 500 }, '30000', '25', '90'],
    ['G14 補登', { side: 'buy', price: '40' }, '40000', '34', '0'],
    ['G16', { price: '165' }, '165000', '141', '495'],
  ])('%s', (_id, input, amount, fee, tax) => {
    expect(estimate(input)).toEqual({ amount, fee, tax })
  })

  it.each([
    ['2016-12-31', '305'],
    ['2017-01-01', '0'],
    ['2027-01-04', '0'],
    ['2036-12-31', '0'],
    ['2037-01-01', '305'],
    ['2037-01-02', '305'],
  ])('G07 債券 ETF 於 %s 賣出', (date, tax) => {
    const input = { securityType: 'bond_etf', date, price: '30.5', shares: 10_000 } as const
    expect(estimate(input)).toEqual({ amount: '305000', fee: '260', tax })
  })
})

it('未滿 1,000 股才用零股最低手續費', () => {
  expect(estimate({ price: '1', shares: 999 }).fee).toBe('1')
  expect(estimate({ price: '1', shares: 1000 }).fee).toBe('20')
  expect(estimate({ price: '1', shares: 1001 }).fee).toBe('20')
})

it('手續費剛好為整數時不會少 1 元', () => {
  expect(estimate({ price: '100', shares: 20_000 }, { feeDiscount: '0.28' }).fee).toBe('798')
})

it('實收與應付金額', () => {
  const input = { price: '648', shares: 300 }
  expect(netAmount('sell', estimate(input))).toBe('193651')
  expect(netAmount('buy', estimate({ ...input, side: 'buy' }))).toBe('194566')
  expect(netAmount('sell', { ...estimate(input), fee: '0' })).toBe('193817')
})
