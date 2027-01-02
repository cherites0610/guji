import { describe, expect, it } from 'vitest'
import type { Note, Transaction, TransactionType, WatchEntry } from '@/api'
import { createMockApi } from '@/api/mock'
import { formatDecimal, formatPercent } from '@/lib/format'
import {
  buildTimeline,
  buyReasons,
  compare,
  daysBetween,
  hasReachedTarget,
  summarizePortfolio,
  summarizeStock,
  type TimelineItem,
} from '.'

let nextId = 1

function transaction(
  type: TransactionType,
  eventDate: string,
  sharesDelta: number,
  amount = 0,
  accountId = 1,
): Transaction {
  return {
    id: nextId++,
    accountId,
    securityId: 1,
    type,
    eventDate,
    seq: 0,
    sharesDelta,
    price: null,
    amount: String(amount),
    fee: '0',
    tax: '0',
    nhiPremium: '0',
    perShare: null,
    payDate: null,
  }
}

function note(type: Note['type'], noteDate: string, body: string, linked?: Transaction): Note {
  const transactionId = linked?.id ?? null
  const fields = { title: '', tags: [], updatedAt: '' }
  return { id: nextId++, securityId: 1, transactionId, type, noteDate, body, ...fields }
}

function watch(addedDate: string, endedDate: string | null = null): WatchEntry {
  const fields = { reason: '', priceAtAdd: null, targetPrice: null, nextReviewDate: null }
  return { id: nextId++, securityId: 1, addedDate, endedDate, ...fields }
}

const bodies = (notes: Note[]) => notes.map((item) => item.body)

async function sampleStocks() {
  const api = createMockApi()
  const securities = await api.listMySecurities()
  return Promise.all(
    securities.map(async ({ id, name }) => {
      const transactions = await api.listTransactions(id)
      const watchEntries = await api.listWatchEntries(id)
      const [price = null] = await api.listLatestPrices([id])
      return { id, name, ...summarizeStock(transactions, watchEntries, price) }
    }),
  )
}

describe('彙總', () => {
  it('假資料的總覽與草圖相同', async () => {
    const stocks = await sampleStocks()
    const total = summarizePortfolio(stocks)
    expect(total.marketValue.toFixed()).toBe('834450')
    expect(total.cost.toFixed()).toBe('773235')
    expect(total.unrealized.toFixed()).toBe('61215')
    expect(formatPercent(total.unrealizedRatio ?? 'NaN')).toBe('7.92%')
    expect(total.realized.toFixed()).toBe('38244')
    expect(total.dividends.toFixed()).toBe('12480')
    expect(total.total.toFixed()).toBe('111939')
    expect(total.unpriced).toBe(0)

    const rows = stocks.map((stock) => [
      stock.name,
      stock.status,
      formatDecimal(stock.unrealized ?? 'NaN', { signed: true }),
      stock.unrealizedRatio && formatPercent(stock.unrealizedRatio, { signed: true }),
    ])
    expect(rows).toEqual([
      ['台積電', '持有中', '+52,002', '+11.15%'],
      ['元大台灣50', '持有中', '+11,521', '+6.40%'],
      ['中華電', '持有中', '−2,308', '−1.82%'],
      ['聯發科', '觀察中', '0', null],
      ['台達電', '觀察中', '0', null],
      ['長榮', '已出清', '0', null],
    ])
    const closed = stocks.find((stock) => stock.name === '長榮')
    expect(formatPercent(closed?.realizedRatio ?? 'NaN')).toBe('3.97%')
    expect(closed?.periods.map(({ from, to }) => daysBetween(from, to ?? ''))).toEqual([125])
  })

  it('沒有收盤價時不當成 0 元', () => {
    const held = [
      transaction('buy', '2026-01-05', 100, 5000),
      transaction('sell', '2026-01-06', -50, 3000),
    ]
    const unpriced = summarizeStock(held, [], null)
    expect(unpriced).toMatchObject({
      marketValue: null,
      unrealized: null,
      unrealizedRatio: null,
      total: null,
    })
    const other = transaction('buy', '2026-01-05', 100, 4000)
    const priced = summarizeStock([other], [], { close: '50' })

    const total = summarizePortfolio([unpriced, priced])
    expect(total.cost.toFixed()).toBe('6500')
    expect(total.marketValue.toFixed()).toBe('5000')
    expect(total.unrealized.toFixed()).toBe('1000')
    // 只和有收盤價的成本比較
    expect(total.unrealizedRatio?.toFixed()).toBe('0.25')
    expect(total.realized.toFixed()).toBe('500')
    expect(total.total.toFixed()).toBe('1500')
    expect(total.unpriced).toBe(1)
  })

  it('沒有任何股票時都是 0', () => {
    const total = summarizePortfolio([])
    expect(total.marketValue.toFixed()).toBe('0')
    expect(total.unrealizedRatio).toBeNull()
  })

  it('多個帳戶各自計算成本後合計', () => {
    const summary = summarizeStock(
      [
        transaction('buy', '2026-01-05', 100, 5000, 1),
        transaction('buy', '2026-01-05', 100, 7000, 2),
        transaction('sell', '2026-02-05', -100, 6000, 1),
      ],
      [],
      { close: '80' },
    )
    expect(summary.status).toBe('持有中')
    expect(summary.shares).toBe(100)
    expect(summary.cost.toFixed()).toBe('7000')
    expect(summary.realized.toFixed()).toBe('1000')
    expect(summary.realizedRatio?.toFixed()).toBe('0.2')
    expect(summary.unrealized?.toFixed()).toBe('1000')
    expect(summary.periods).toHaveLength(1)
  })
})

describe('狀態', () => {
  const buy = transaction('buy', '2026-01-05', 100, 5000)
  const sell = transaction('sell', '2026-02-05', -100, 6000)
  const again = transaction('buy', '2026-03-05', 50, 3000)
  const active = watch('2026-01-01')
  const ended = watch('2026-01-01', '2026-01-02')

  it.each([
    ['持有中', [buy], [active]],
    ['持有中', [buy, sell, again], []],
    ['觀察中', [], [active]],
    ['觀察中', [buy, sell], [ended, active]],
    ['已出清', [buy, sell], [ended]],
    ['其他', [], [ended]],
    ['其他', [], []],
  ])('%s', (status, transactions, watchEntries) => {
    expect(summarizeStock(transactions, watchEntries, null).status).toBe(status)
  })
})

describe('買進理由', () => {
  const first = transaction('buy', '2026-01-05', 100, 5000)
  const soldOut = transaction('sell', '2026-02-05', -100, 6000)
  const second = transaction('buy', '2026-02-05', 100, 5500)
  const partial = transaction('sell', '2026-03-05', -50, 3000)
  const third = transaction('buy', '2026-04-05', 100, 7000)
  const summary = summarizeStock([third, partial, second, soldOut, first], [], null)
  const notes = [
    note('buy_reason', '2026-04-05', '第三次', third),
    note('buy_reason', '2026-02-05', '第二次', second),
    note('buy_reason', '2026-01-05', '第一次', first),
    note('buy_reason', '2026-02-20', '沒有連到交易'),
    note('buy_reason', '2026-01-04', '買進之前'),
    note('general', '2026-02-20', '一般筆記'),
  ]

  it('只取本次持有期間', () => {
    expect(bodies(buyReasons(summary, notes))).toEqual(['第二次', '沒有連到交易', '第三次'])
  })

  it('賣出時取該次持有期間中，賣出之前的理由', () => {
    expect(bodies(buyReasons(summary, notes, soldOut))).toEqual(['第一次'])
    expect(bodies(buyReasons(summary, notes, partial))).toEqual(['第二次', '沒有連到交易'])
  })

  it('沒有庫存時沒有目前的理由', () => {
    expect(buyReasons(summarizeStock([first, soldOut], [], null), notes)).toEqual([])
  })

  it('出清之後的股利不算新的持有期間', () => {
    const dividend = transaction('cash_dividend', '2026-02-10', 0, 100)
    const { periods, dividends } = summarizeStock([first, soldOut, dividend], [], null)
    expect(periods).toMatchObject([{ from: '2026-01-05', to: '2026-02-05' }])
    expect(dividends.toFixed()).toBe('100')
  })
})

function describeItem(item: TimelineItem) {
  if (item.kind === 'note') return item.note.body
  return item.kind === 'transaction' ? item.step.event.type : item.kind
}

describe('時間軸', () => {
  it('同一天的順序固定，由新到舊', () => {
    const date = '2026-01-05'
    const buy = transaction('buy', date, 100, 5000)
    const sell = transaction('sell', date, -50, 3000)
    const split = transaction('split', date, 100)
    const opening = transaction('opening', '2026-01-02', 100, 4000)
    const notes = [note('general', date, '筆記一'), note('research', date, '筆記二')]
    const watches = [watch('2026-01-06'), watch(date, date)]
    const expected = [
      'watch-start',
      'watch-end',
      '筆記二',
      '筆記一',
      'sell',
      'buy',
      'split',
      'watch-start',
      'opening',
    ]
    const transactions = [buy, sell, split, opening]
    const forward = buildTimeline(summarizeStock(transactions, [], null), notes, watches)
    expect(forward.map(describeItem)).toEqual(expected)
    const backward = buildTimeline(
      summarizeStock(transactions.toReversed(), [], null),
      notes.toReversed(),
      watches.toReversed(),
    )
    expect(backward).toEqual(forward)
  })

  it('理由與檢討併入交易，其他筆記另外列出', () => {
    const buy = transaction('buy', '2026-01-05', 100, 5000)
    const sell = transaction('sell', '2026-02-05', -50, 3000)
    const notes = [
      note('buy_reason', '2026-01-05', '理由', buy),
      note('sell_review', '2026-02-05', '檢討', sell),
      note('general', '2026-02-06', '連到賣出的一般筆記', sell),
      note('buy_reason', '2026-01-10', '沒有連到交易的理由'),
    ]
    const items = buildTimeline(summarizeStock([buy, sell], [], null), notes, [])
    expect(items.map(describeItem)).toEqual([
      '連到賣出的一般筆記',
      'sell',
      '沒有連到交易的理由',
      'buy',
    ])
    const [, sale, , purchase] = items
    if (sale?.kind !== 'transaction' || purchase?.kind !== 'transaction') throw new Error('順序錯誤')
    expect(bodies(sale.reasons)).toEqual(['檢討'])
    expect(bodies(sale.buyReasons)).toEqual(['理由', '沒有連到交易的理由'])
    expect(sale.step.realized?.toFixed()).toBe('500')
    expect(bodies(purchase.reasons)).toEqual(['理由'])
    expect(purchase.buyReasons).toEqual([])
  })
})

describe('漲跌與日期', () => {
  it.each([
    ['距離目標價', '1200', '1150', '−50', '−4.2%'],
    ['距離較高的目標價', '648', '720', '+72', '+11.1%'],
    ['加入至今', '1285', '1200', '−85', '−6.6%'],
  ])('%s', (_name, from, to, amount, ratio) => {
    const change = compare(from, to)
    expect(formatDecimal(change.amount, { signed: true })).toBe(amount)
    expect(formatPercent(change.ratio ?? 'NaN', { signed: true, digits: 1 })).toBe(ratio)
  })

  it('原價為 0 時沒有比例', () => {
    expect(compare('0', '10').ratio).toBeNull()
  })

  it.each([
    ['等下跌，還沒到', '1285', '1150', '1150.5', false],
    ['等下跌，剛好到', '1285', '1150', '1150.00', true],
    ['等下跌，已經更低', '1285', '1150', '1100', true],
    ['等上漲，還沒到', '612', '720', '648', false],
    ['等上漲，已經更高', '612', '720', '725', true],
    ['不知道方向', null, '720', '725', false],
    ['沒有目標價', '612', null, '648', false],
  ])('%s', (_name, priceAtAdd, targetPrice, close, expected) => {
    expect(hasReachedTarget({ priceAtAdd, targetPrice }, close)).toBe(expected)
  })

  it('距離檢視日的天數，已過期為負', () => {
    expect(daysBetween('2026-12-31', '2027-01-05')).toBe(5)
    expect(daysBetween('2026-12-31', '2026-12-31')).toBe(0)
    expect(daysBetween('2026-12-31', '2026-12-27')).toBe(-4)
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2)
  })
})
