import { describe, expect, it } from 'vitest'
import { formatDecimal } from '@/lib/format'
import { averageCost, LedgerError, replay, type Ledger, type LedgerEvent } from '.'

type Change = Partial<LedgerEvent>

/** 依呼叫順序編號，日期預設相同 */
function book() {
  let id = 0
  const event = (
    type: LedgerEvent['type'],
    sharesDelta: number,
    amount: number,
    change: Change,
  ) => ({
    id: ++id,
    accountId: 1,
    securityId: 1,
    type,
    eventDate: '2026-01-05',
    sharesDelta,
    amount: String(amount),
    fee: '0',
    tax: '0',
    nhiPremium: '0',
    ...change,
  })
  return {
    opening: (shares: number, cost: number, change: Change = {}) =>
      event('opening', shares, cost, { eventDate: '2026-01-01', ...change }),
    buy: (shares: number, amount: number, fee: number, change: Change = {}) =>
      event('buy', shares, amount, { fee: String(fee), ...change }),
    sell: (shares: number, amount: number, fee: number, tax: number, change: Change = {}) =>
      event('sell', -shares, amount, { fee: String(fee), tax: String(tax), ...change }),
    event,
  }
}

function replayOne(events: LedgerEvent[]): Ledger {
  const ledgers = replay(events)
  expect(ledgers).toHaveLength(1)
  return ledgers[0] as Ledger
}

/** 股數、成本、顯示的均價 */
function position(ledger: Pick<Ledger, 'shares' | 'cost'>) {
  const average = averageCost(ledger)
  return [
    ledger.shares,
    ledger.cost.toFixed(),
    average === null ? null : formatDecimal(average, { digits: 2 }),
  ]
}

const shown = (value: Ledger['cost'] | null | undefined) =>
  value ? formatDecimal(value, { digits: 0, signed: true }) : null

const realized = (ledger: Ledger) =>
  ledger.steps.flatMap((step) => (step.realized ? [step.realized.toFixed()] : []))

const ids = (ledger: Ledger) => ledger.steps.map((step) => step.event.id)

function failure(events: LedgerEvent[]) {
  try {
    replay(events)
  } catch (error) {
    expect(error).toBeInstanceOf(LedgerError)
    return error as LedgerError
  }
  throw new Error('應該被拒絕')
}

describe('買賣', () => {
  it('G02 多次加碼、股利與部分賣出', () => {
    const { buy, sell, event } = book()
    const events = [
      buy(1000, 578000, 494),
      event('cash_dividend', 0, 5000, { fee: '10' }),
      buy(200, 121000, 103),
      sell(400, 264000, 225, 792),
      sell(300, 194400, 166, 583),
    ].map((row, index) => ({ ...row, eventDate: `2026-0${index + 1}-05` }))
    const ledger = replayOne(events)

    expect(ledger.steps.map(position)).toEqual([
      [1000, '578494', '578.49'],
      [1000, '578494', '578.49'],
      [1200, '699597', '583.00'],
      [800, '466398', '583.00'],
      [500, '291498.75', '583.00'],
    ])
    expect(realized(ledger)).toEqual(['29784', '18751.75'])
    expect(shown(ledger.steps[4]?.realized)).toBe('+18,752')
    expect(ledger.dividends.toFixed()).toBe('4990')
    expect(shown(ledger.realized)).toBe('+48,536')
  })

  it('G03 虧損賣出', () => {
    const { opening, sell } = book()
    const ledger = replayOne([opening(1000, 126810), sell(1000, 124500, 106, 373)])
    expect(shown(ledger.realized)).toBe('−2,789')
  })

  it('G04 除不盡與全部賣出', () => {
    const { buy, sell } = book()
    const ledger = replayOne([
      buy(3, 300, 1),
      sell(1, 110, 1, 0),
      sell(1, 110, 1, 0),
      sell(1, 110, 1, 0),
    ])
    expect(ledger.steps.slice(1).map((step) => shown(step.realized))).toEqual(['+9', '+9', '+9'])
    expect(position(ledger)).toEqual([0, '0', null])
    expect(ledger.realized.toFixed()).toBe('26')
  })

  it('G05 賣完再買', () => {
    const { buy, sell } = book()
    const ledger = replayOne([
      buy(1000, 50000, 42),
      sell(1000, 55000, 47, 165),
      buy(1000, 60000, 51),
    ])
    expect(ledger.steps.map(position)).toEqual([
      [1000, '50042', '50.04'],
      [0, '0', null],
      [1000, '60051', '60.05'],
    ])
    expect(ledger.realized.toFixed()).toBe('4746')
  })

  it('G06 ETF', () => {
    const { buy, sell } = book()
    const ledger = replayOne([buy(3000, 180000, 153), sell(1000, 63850, 54, 63)])
    expect(ledger.realized.toFixed()).toBe('3682')
    expect(position(ledger)).toEqual([2000, '120102', '60.05'])
  })

  it('G07 債券 ETF', () => {
    const { buy, sell } = book()
    const ledger = replayOne([buy(10_000, 300000, 256), sell(10_000, 305000, 260, 0)])
    expect(ledger.realized.toFixed()).toBe('4484')
  })

  it('除不盡之後剛好為 .5 時仍正確進位', () => {
    const { buy, sell } = book()
    const ledger = replayOne([buy(6, 301, 0), sell(1, 100, 0, 0), sell(3, 300, 0, 0)])
    // 300 − 301 × 3 ÷ 6 = 149.5
    expect(shown(ledger.steps[2]?.realized)).toBe('+150')
    const loss = replayOne([buy(6, 301, 0), sell(1, 0, 0, 0), sell(3, 1, 0, 0)])
    // 1 − 150.5 = −149.5
    expect(shown(loss.steps[2]?.realized)).toBe('−150')
  })
})

describe('股利與公司行動', () => {
  it('G08 現金股利與補充保費', () => {
    const { opening, event } = book()
    const dividend = event('cash_dividend', 0, 50000, { fee: '10', nhiPremium: '1055' })
    const ledger = replayOne([opening(10_000, 500000), dividend])
    expect(ledger.dividends.toFixed()).toBe('48935')
    expect(position(ledger)).toEqual([10_000, '500000', '50.00'])
    expect(realized(ledger)).toEqual([])
  })

  it('G09 股票股利', () => {
    const { buy, sell, event } = book()
    const ledger = replayOne([
      buy(1000, 50000, 42),
      event('stock_dividend', 100, 3, { eventDate: '2026-02-05' }),
      sell(1100, 60500, 51, 181, { eventDate: '2026-03-05' }),
    ])
    expect(position(ledger.steps[1] as Ledger['steps'][0])).toEqual([1100, '50042', '45.49'])
    expect(ledger.dividends.toFixed()).toBe('3')
    expect(ledger.realized.toFixed()).toBe('10226')
  })

  it.each([
    ['1 拆 4', 800, 466398, 2400, 0, [3200, '466398', '145.75']],
    ['10 併 1', 1003, 20060, -903, 6, [100, '20054', '200.54']],
  ])('G10 %s', (_name, shares, cost, delta, cash, expected) => {
    const { opening, event } = book()
    const ledger = replayOne([opening(shares, cost), event('split', delta, cash, {})])
    expect(position(ledger)).toEqual(expected)
    expect(realized(ledger)).toEqual([])
  })

  it.each([
    ['退還現金', -200, 2000, [800, '48042', '60.05']],
    ['彌補虧損', -300, 0, [700, '50042', '71.49']],
  ])('G11 減資：%s', (_name, delta, cash, expected) => {
    const { buy, event } = book()
    const reduction = event('capital_reduction', delta, cash, { eventDate: '2026-02-05' })
    const ledger = replayOne([buy(1000, 50000, 42), reduction])
    expect(position(ledger)).toEqual(expected)
    expect(realized(ledger)).toEqual([])
  })

  it('G12 退還現金超過成本', () => {
    const { opening, event } = book()
    const ledger = replayOne([opening(1000, 1500), event('capital_reduction', -100, 2000, {})])
    expect(position(ledger)).toEqual([900, '0', '0.00'])
    expect(ledger.realized.toFixed()).toBe('500')
  })

  it('反分割後沒有股數時，剩餘成本列為已實現損失', () => {
    const { opening, event } = book()
    const ledger = replayOne([opening(5, 100), event('split', -5, 30, {})])
    expect(position(ledger)).toEqual([0, '0', null])
    expect(ledger.realized.toFixed()).toBe('-70')
  })

  it('G13 現金增資', () => {
    const { buy } = book()
    const ledger = replayOne([buy(1000, 50000, 42), buy(100, 4000, 0)])
    expect(position(ledger)).toEqual([1100, '54042', '49.13'])
  })
})

describe('順序與檢查', () => {
  it('G14 補登舊交易，刪除後回到原本結果', () => {
    const { buy, sell } = book()
    const original = [buy(1000, 50000, 42), sell(500, 30000, 25, 90, { eventDate: '2026-03-05' })]
    const added = buy(1000, 40000, 34, { eventDate: '2026-02-05' })

    const before = replayOne(original)
    expect(before.realized.toFixed()).toBe('4864')
    expect(position(before).slice(0, 2)).toEqual([500, '25021'])

    const after = replayOne([...original, added])
    expect(after.realized.toFixed()).toBe('7366')
    expect(position(after).slice(0, 2)).toEqual([1500, '67557'])
  })

  it('結果與輸入順序無關', () => {
    const { opening, buy, sell, event } = book()
    const events = [
      opening(700, 41234),
      buy(300, 20001, 17),
      event('split', 1000, 0, { eventDate: '2026-02-05' }),
      sell(300, 11111, 9, 33, { eventDate: '2026-02-05' }),
      sell(700, 23456, 20, 70, { eventDate: '2026-03-05' }),
    ]
    const expected = replayOne(events)
    expect(ids(expected)).toEqual([1, 2, 3, 4, 5])
    const mixed = [4, 2, 0, 3, 1].map((index) => events[index] as LedgerEvent)
    for (const shuffled of [events.toReversed(), mixed]) {
      expect(replayOne(shuffled)).toEqual(expected)
    }
  })

  describe('G15 賣超', () => {
    const { buy, sell } = book()
    const bought = buy(1000, 50000, 42, { eventDate: '2026-01-05' })
    const sold = sell(400, 20000, 20, 60, { eventDate: '2026-03-05' })
    const later = buy(500, 25000, 21, { eventDate: '2026-04-05' })

    it('新增 2/5 賣出 700 股', () => {
      const added = { ...sell(700, 35000, 29, 105, { eventDate: '2026-02-05' }), id: null }
      const error = failure([bought, sold, later, added])
      expect(error.event).toBe(sold)
      expect(error.message).toBe('2026/3/05 賣出 400 股時，庫存只有 300 股')
    })

    it('刪除 1/5 買進', () => {
      expect(failure([sold, later]).event).toBe(sold)
    })

    it('把 3/5 改成賣出 1,000 股或 1,001 股', () => {
      const ledger = replayOne([bought, { ...sold, sharesDelta: -1000 }, later])
      expect(ledger.steps[1]?.shares).toBe(0)
      const tooMany = { ...sold, sharesDelta: -1001 }
      expect(failure([bought, tooMany, later]).event).toBe(tooMany)
    })
  })

  it.each([
    ['split', '分割'],
    ['stock_dividend', '配股'],
  ] as const)('刪除買進後，%s 不會憑空產生股數', (type, action) => {
    const { buy, event } = book()
    const added = event(type, 300, 0, { eventDate: '2026-02-05' })
    expect(replayOne([buy(100, 5000, 20), added]).shares).toBe(400)
    const error = failure([added])
    expect(error.event).toBe(added)
    expect(error.message).toBe(`2026/2/05 ${action}時沒有庫存`)
  })

  it('G16 同一天的公司行動排在買賣前面', () => {
    const { opening, sell, event } = book()
    const ledger = replayOne([
      opening(800, 466398),
      sell(1000, 165000, 141, 495),
      event('split', 2400, 0, {}),
    ])
    expect(ledger.steps.map((step) => step.event.type)).toEqual(['opening', 'split', 'sell'])
    expect(realized(ledger)).toEqual(['18614.625'])
    expect(shown(ledger.realized)).toBe('+18,615')
    expect(position(ledger)).toEqual([2200, '320648.625', '145.75'])
  })

  it('尚未存檔的交易排在同日最後', () => {
    const { buy, sell } = book()
    const draft = { ...sell(1000, 50000, 42, 150), id: null }
    expect(replayOne([draft, buy(1000, 50000, 42)]).shares).toBe(0)
  })

  it('期初庫存必須是第一筆', () => {
    const { opening, buy } = book()
    const late = opening(1000, 50000, { eventDate: '2026-02-01' })
    expect(failure([buy(1000, 50000, 42), late]).event).toBe(late)
  })

  it('不同帳戶或股票分開計算', () => {
    const { buy, sell } = book()
    const ledgers = replay([
      buy(1000, 50000, 42),
      buy(2000, 60000, 51, { securityId: 2 }),
      buy(3000, 90000, 76, { accountId: 2 }),
    ])
    expect(ledgers.map((row) => [row.accountId, row.securityId, row.shares])).toEqual([
      [1, 1, 1000],
      [1, 2, 2000],
      [2, 1, 3000],
    ])
    failure([buy(1000, 50000, 42), sell(1, 50, 1, 0, { accountId: 2 })])
    expect(replay([])).toEqual([])
  })
})
