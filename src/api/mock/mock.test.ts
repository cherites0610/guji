import { beforeEach, describe, expect, expectTypeOf, it } from 'vitest'
import { ApiError, toApiError } from '../errors'
import type {
  AccountInput,
  Api,
  LatestPrice,
  NoteFilter,
  NoteInput,
  Transaction,
  TransactionInput,
  WatchEntry,
} from '../types'
import { createMockApi } from '.'

const TSMC = 1
const MEDIATEK = 4
const FOXCONN = 7

const buy: TransactionInput = {
  accountId: 1,
  securityId: FOXCONN,
  type: 'buy',
  eventDate: '2026-12-31',
  sharesDelta: 1000,
  price: '203',
  amount: '203000',
  fee: '173',
  tax: '0',
  nhiPremium: '0',
  perShare: null,
  payDate: null,
}

const note: NoteInput = {
  securityId: FOXCONN,
  transactionId: null,
  type: 'general',
  title: '測試',
  body: '內文',
  noteDate: '2026-12-31',
  tags: [],
}

let api: Api
beforeEach(() => {
  api = createMockApi()
})

async function failure(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ApiError)
  return (error as ApiError).data
}

async function noteIds(filter: NoteFilter) {
  return (await api.listNotes(filter)).map((item) => item.id)
}

async function symbols(query: string) {
  return (await api.searchSecurities(query)).map((item) => item.symbol)
}

describe('型別', () => {
  it('金額、價格與費率都是字串', () => {
    expectTypeOf<Transaction['amount' | 'fee' | 'tax' | 'nhiPremium']>().toEqualTypeOf<string>()
    expectTypeOf<Transaction['price' | 'perShare']>().toEqualTypeOf<string | null>()
    expectTypeOf<AccountInput[keyof AccountInput]>().toEqualTypeOf<string>()
    expectTypeOf<LatestPrice['close']>().toEqualTypeOf<string>()
    expectTypeOf<WatchEntry['priceAtAdd' | 'targetPrice']>().toEqualTypeOf<string | null>()
  })
})

describe('情境', () => {
  it('持有中、觀察中、已出清都有', async () => {
    const [transactions, watches] = [await api.listTransactions(), await api.listWatchEntries()]
    const rows = (id: number) => transactions.filter((row) => row.securityId === id)
    const total = (id: number) => rows(id).reduce((sum, row) => sum + row.sharesDelta, 0)

    expect([1, 2, 3].map(total)).toEqual([800, 3000, 1000])
    expect(watches.map((entry) => entry.securityId).filter((id) => total(id) === 0)).toEqual([5, 4])
    expect(rows(6)).toHaveLength(2)
    expect(total(6)).toBe(0)
  })

  it('空白情境沒有任何個人紀錄，但可以搜尋股票', async () => {
    const blank = createMockApi('empty')
    expect(await blank.listMySecurities()).toEqual([])
    expect(await blank.listTransactions()).toEqual([])
    expect(await blank.listNotes()).toEqual([])
    expect(await blank.listWatchEntries()).toEqual([])
    expect(await blank.searchSecurities('2330')).toHaveLength(1)
  })

  it('重新建立後還原', async () => {
    await api.deleteNote(1)
    expect(await api.listNotes()).toHaveLength(7)
    expect(await createMockApi().listNotes()).toHaveLength(8)
  })

  it('修改傳回的物件不影響資料', async () => {
    const security = await api.getSecurity(TSMC)
    security.name = '改掉'
    expect((await api.getSecurity(TSMC)).name).toBe('台積電')
  })
})

describe('錯誤', () => {
  it('不合規則的資料帶有欄位名稱', async () => {
    const cases: [Partial<TransactionInput>, string][] = [
      [{ eventDate: '2026-02-30' }, 'eventDate'],
      [{ amount: '1,000' }, 'amount'],
      [{ fee: '-1' }, 'fee'],
      [{ sharesDelta: -1000 }, 'sharesDelta'],
      [{ sharesDelta: 0.5 }, 'sharesDelta'],
      [{ price: null }, 'price'],
    ]
    for (const [change, field] of cases) {
      const error = await failure(api.createTransaction({ ...buy, ...change }))
      expect(error).toMatchObject({ kind: 'validation', code: 'invalid', field })
    }
    expect(await api.listTransactions(FOXCONN)).toEqual([])
  })

  it('不存在的資料', async () => {
    expect(await failure(api.getNote(999))).toMatchObject({ code: 'not_found' })
  })

  it('無法辨識的錯誤視為系統錯誤', () => {
    expect(toApiError(new Error('磁碟空間不足')).data).toEqual({
      kind: 'system',
      message: '磁碟空間不足',
    })
    expect(toApiError({ kind: 'validation', message: '缺少欄位' }).data.kind).toBe('system')
    const data = { kind: 'validation', code: 'duplicate', message: '重複', field: null } as const
    expect(toApiError(data).data).toEqual(data)
  })
})

describe('交易', () => {
  it('依重播順序排列', async () => {
    await api.createTransaction(buy)
    await api.createTransaction({
      ...buy,
      type: 'stock_dividend',
      price: null,
      amount: '0',
      fee: '0',
    })
    await api.createTransaction({ ...buy, type: 'opening', price: null })
    const types = (await api.listTransactions(FOXCONN)).map((row) => row.type)
    expect(types).toEqual(['opening', 'stock_dividend', 'buy'])
  })

  it('期初庫存只能有一筆', async () => {
    const opening: TransactionInput = { ...buy, type: 'opening', price: null }
    const { id } = await api.createTransaction(opening)
    expect(await failure(api.createTransaction(opening))).toMatchObject({ code: 'duplicate' })
    await api.updateTransaction(id, { ...opening, sharesDelta: 2000 })
  })

  it('買進理由隨交易新增、修改與刪除', async () => {
    const { id } = await api.createTransaction({ ...buy, reason: '便宜' })
    const reasons = () => api.listNotes({ securityId: FOXCONN })
    expect(await reasons()).toMatchObject([{ type: 'buy_reason', transactionId: id, body: '便宜' }])

    await api.updateTransaction(id, { ...buy, fee: '100' })
    expect(await reasons()).toMatchObject([{ body: '便宜' }])
    await api.updateTransaction(id, { ...buy, reason: '很便宜' })
    expect(await reasons()).toMatchObject([{ body: '很便宜' }])
    await api.updateTransaction(id, { ...buy, reason: '' })
    expect(await reasons()).toEqual([])
  })

  it('修改股票時，理由跟著移動', async () => {
    const { id } = await api.createTransaction({ ...buy, reason: '便宜' })
    await api.updateTransaction(id, { ...buy, securityId: MEDIATEK })
    expect(await api.listNotes({ securityId: FOXCONN })).toEqual([])
    expect(await api.listNotes({ type: 'buy_reason', securityId: MEDIATEK })).toHaveLength(1)
  })

  it('修改成交日時，同一天的理由跟著移動', async () => {
    const { id } = await api.createTransaction({ ...buy, reason: '便宜' })
    await api.updateTransaction(id, { ...buy, eventDate: '2026-12-01' })
    expect(await api.listNotes({ securityId: FOXCONN })).toMatchObject([{ noteDate: '2026-12-01' }])
  })

  it('刪除後保留筆記，改為一般筆記', async () => {
    await api.deleteTransaction(1)
    expect(await api.getNote(2)).toMatchObject({ type: 'general', transactionId: null })
  })
})

describe('筆記', () => {
  it('篩選與排序', async () => {
    expect(await noteIds({})).toEqual([8, 7, 6, 5, 4, 3, 2, 1])
    expect(await noteIds({ securityId: null })).toEqual([7])
    expect(await noteIds({ tag: '半導體' })).toEqual([6])
    expect(await noteIds({ query: '營收', securityId: TSMC })).toEqual([6, 4])
  })

  it('標籤不分大小寫，不重複', async () => {
    await api.createNote({ ...note, tags: ['ETF', 'etf '] })
    await api.createNote({ ...note, tags: ['Etf'] })
    expect((await api.listTags())[0]).toEqual({ name: 'ETF', count: 2 })
  })

  it('連結的交易必須是同一檔股票', async () => {
    expect(await failure(api.createNote({ ...note, transactionId: 1 }))).toMatchObject({
      field: 'securityId',
    })
  })
})

describe('股票、收盤價與觀察', () => {
  it('以代號開頭或名稱搜尋', async () => {
    expect(await symbols('23')).toEqual(['2303', '2308', '2317', '2330', '2382'])
    expect(await symbols('台積')).toEqual(['2330'])
    expect(await symbols(' ')).toEqual([])
  })

  it('不可重複新增股票', async () => {
    const input = { market: 'TWSE', symbol: '2330', name: '重複', type: 'stock' } as const
    for (const symbol of ['2330', ' 2330 ']) {
      const promise = api.createSecurity({ ...input, symbol })
      expect(await failure(promise)).toMatchObject({ code: 'duplicate' })
    }
  })

  it('手動收盤價取代同日資料', async () => {
    await api.setManualPrice({ securityId: TSMC, date: '2026-12-31', close: '650' })
    expect(await api.listLatestPrices([TSMC])).toEqual([
      {
        securityId: TSMC,
        date: '2026-12-31',
        close: '650',
        source: 'manual',
        previousClose: '642',
      },
    ])
  })

  it('同一檔只能有一筆進行中的觀察', async () => {
    const input = {
      securityId: MEDIATEK,
      addedDate: '2026-12-31',
      reason: '',
      priceAtAdd: null,
      targetPrice: null,
      nextReviewDate: null,
    }
    expect(await failure(api.createWatchEntry(input))).toMatchObject({ code: 'duplicate' })
    expect(await failure(api.endWatchEntry(2, '2026-10-04'))).toMatchObject({ field: 'endedDate' })
    await api.endWatchEntry(2, '2026-12-31')
    const missing = api.updateWatchEntry(2, { ...input, securityId: 999 })
    expect(await failure(missing)).toMatchObject({ code: 'not_found' })
    await api.createWatchEntry(input)
    expect(await api.listWatchEntries(MEDIATEK)).toHaveLength(2)
  })
})
