import { expect, it } from 'vitest'
import { formatDate, formatDecimal, formatMonthDay, formatPercent } from './format'

it('加上千分位', () => {
  const cases = {
    '0': '0',
    '999': '999',
    '1000': '1,000',
    '834450': '834,450',
    '1234567.8901': '1,234,567.8901',
    '-2308': '−2,308',
  }
  for (const [value, expected] of Object.entries(cases)) {
    expect(formatDecimal(value)).toBe(expected)
  }
})

it('超過浮點數精確範圍仍正確', () => {
  expect(formatDecimal('9007199254740993.01')).toBe('9,007,199,254,740,993.01')
  expect(formatDecimal('123456789012345678901234567890')).toBe(
    '123,456,789,012,345,678,901,234,567,890',
  )
})

it('四捨五入到指定位數', () => {
  expect(formatDecimal('583', { digits: 2 })).toBe('583.00')
  expect(formatDecimal('1.005', { digits: 2 })).toBe('1.01')
  expect(formatDecimal('-999.5', { digits: 0 })).toBe('−1,000')
  // 除不盡的尾數不影響進位
  expect(formatDecimal('149.49999999999999999999', { digits: 0 })).toBe('150')
  expect(formatDecimal('149.4999', { digits: 0 })).toBe('149')
})

it('損益帶正負號，進位後為 0 時不帶', () => {
  const signed = { digits: 0, signed: true }
  expect(formatDecimal('52002', signed)).toBe('+52,002')
  expect(formatDecimal('-2308', signed)).toBe('−2,308')
  expect(formatDecimal('0.4', signed)).toBe('0')
  expect(formatDecimal('-0.4', signed)).toBe('0')
})

it('百分比', () => {
  expect(formatPercent('0.111497', { signed: true })).toBe('+11.15%')
  expect(formatPercent('-0.0182', { signed: true })).toBe('−1.82%')
  expect(formatPercent('0.0417', { digits: 1 })).toBe('4.2%')
})

it('日期', () => {
  expect(formatDate('2026-12-31')).toBe('2026/12/31')
  expect(formatDate('2027-01-05')).toBe('2027/1/05')
  expect(formatMonthDay('2026-04-09')).toBe('4/09')
})
