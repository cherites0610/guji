import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api, type Transaction, type WatchEntry } from '@/api'
import { createMockApi } from '@/api/mock'
import { closeDialog } from '@/dialogs'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const [TSMC, MEDIATEK, EVERGREEN] = [1, 4, 6]

let container: HTMLElement
let root: Root

// 每個測試使用全新的假資料
beforeEach(() => {
  const fresh = createMockApi()
  for (const name of Object.keys(api) as (keyof typeof api)[]) {
    vi.spyOn(api, name).mockImplementation(fresh[name] as never)
  }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => closeDialog())
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

async function open(securityId: number) {
  window.location.hash = `#/stocks/${securityId}`
  await act(async () => root.render(<App />))
}

const textOf = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll(/\s+/g, ' ').trim()
const header = () => textOf(container.querySelector('header'))
const cards = () => [...container.querySelectorAll('aside section')].map(textOf)
const rows = () => [...container.querySelectorAll('main li')].map(textOf)
const byName = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent) === name,
  )
const click = (name: string) => act(async () => byName(name)?.click())

async function type(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)
  if (!input) throw new Error(`找不到 ${selector}`)
  const prototype = Object.getPrototypeOf(input) as object
  await act(async () => {
    // 經由原型設定，React 才會視為使用者輸入
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const submit = (selector: string) =>
  act(async () => document.querySelector<HTMLFormElement>(selector)?.requestSubmit())

it('持有中：損益、理由與觀察和草圖一致', async () => {
  await open(TSMC)
  expect(header()).toBe(
    '台積電 2330上市，持有中，第一次買進至今 266 天 修改648▲上漲6（0.93%）2026/12/31 收盤，證交所 修改',
  )
  expect(cards()).toEqual([
    '未實現損益+52,002+11.15%庫存800 股均價583.00成本466,398市值518,400',
    '已實現損益+29,784累計股利4,990含息總損益+86,776',
    '為什麼持有4/09 買進回到目標價以下，長期需求沒有改變，願意放三年。' +
      '8/20 加碼營收連續成長，用零股小幅加碼。',
    '觀察編輯目標價720還差11.1%下次檢視2027/1/15',
  ])
})

it('觀察中：距離目標價、檢視日與原因', async () => {
  await open(MEDIATEK)
  expect(header()).toContain('上市，觀察中，已觀察 87 天 修改1,200▼下跌15（1.23%）')
  expect(cards()).toEqual([
    '距離目標價4.2%再跌 50 就到 1,150加入時1,285加入至今−6.61%',
    '下次檢視編輯1/05還有 5 天',
    '為什麼觀察產品線完整，但目前價格偏高，想等回檔再買。',
  ])
  expect(rows()).toEqual([
    '12/20先不急著買研究離目標價還有一段。等下一次月營收出來，再決定要不要調整目標。',
    '10/05加入觀察當時 1,285，等 1,150 以下產品線完整，但目前價格偏高，想等回檔再買。',
  ])
})

it('已出清：已實現損益與賣出之後，可重新加入觀察', async () => {
  await open(EVERGREEN)
  expect(header()).toContain('上市，已出清，持有 125 天 修改218▲上漲1（0.46%）')
  expect(cards()).toEqual([
    '已實現損益+8,460+3.97%累計股利0含息總損益+8,460',
    '賣出之後賣出價222.5目前收盤218賣出至今−2.02%',
    '觀察沒有進行中的觀察。重新加入觀察',
  ])
  await click('重新加入觀察')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('加入觀察')
})

it('時間軸並排買進理由與賣出檢討', async () => {
  await open(TSMC)
  expect(rows()).toEqual([
    '11/15法說會後的想法研究成長動能還在，但市場預期也拉高了。' +
      '剩下的部位先不動，下次檢視時看營收有沒有跟上。 …#法說會#半導體',
    '10/21賣出400 股，每股 660手續費 225，證交稅 792264,000已實現 +29,784' +
      '當初買進的理由4/09回到目標價以下，長期需求沒有改變，願意放三年。' +
      '8/20營收連續成長，用零股小幅加碼。' +
      '賣出檢討漲得比預期快，先收回三分之一。理由沒變，所以沒有全賣。',
    '8/20買進200 股，每股 605手續費 103121,000營收連續成長，用零股小幅加碼。',
    '6/12現金股利每股 5 元，1,000 股匯費 10，7/10 入帳5,000',
    '4/09買進1,000 股，每股 578手續費 494578,000' +
      '回到目標價以下，長期需求沒有改變，願意放三年。',
    '3/02加入觀察當時 612，等 720 以上',
  ])
})

it('時間軸可依類型篩選', async () => {
  await open(TSMC)
  const dates = () => [...container.querySelectorAll('main li time')].map(textOf)
  for (const [filter, expected] of [
    ['交易', ['10/21', '8/20', '4/09']],
    ['股利', ['6/12']],
    ['筆記', ['11/15']],
    ['觀察', ['3/02']],
    ['全部', ['11/15', '10/21', '8/20', '6/12', '4/09', '3/02']],
  ] as const) {
    await click(filter)
    expect(dates()).toEqual(expected)
  }
  await open(EVERGREEN)
  await click('股利')
  expect(container.querySelector('main')?.textContent).toContain('沒有符合的紀錄')
})

it('點時間軸上的項目即可修改', async () => {
  await open(TSMC)
  await click('賣出')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('修改交易')
  await act(async () => closeDialog())
  await click('加入觀察')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('編輯觀察')
  await act(async () => closeDialog())
  await click('法說會後的想法')
  expect(window.location.hash).toBe('#/notes/6')
})

it('快速筆記儲存後立即出現在時間軸', async () => {
  await open(TSMC)
  expect(byName('記下來')?.disabled).toBe(true)
  await type('textarea', '月營收符合預期\n先不動')
  await submit('main form')
  expect(rows()[0]).toBe('12/31月營收符合預期 先不動一般筆記')
  expect(container.querySelector('textarea')?.value).toBe('')
})

it('開著程式跨日後，快速筆記記在新的一天', async () => {
  await open(TSMC)
  const info = await api.getAppInfo()
  vi.spyOn(api, 'getAppInfo').mockResolvedValue({ ...info, today: '2027-01-01' })
  await type('textarea', '> 700 就賣一半')
  await submit('main form')
  expect(rows()[0]).toBe('1/01> 700 就賣一半一般筆記')
})

it('快速筆記寫下的買進理由不顯示跳脫符號', async () => {
  await open(TSMC)
  const select = container.querySelector<HTMLSelectElement>('main select')
  await act(async () => {
    if (select) select.value = 'buy_reason'
    select?.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await type('textarea', '> 700 就賣一半')
  await submit('main form')
  expect(cards()[2]).toContain('12/31> 700 就賣一半')
})

it('快速筆記儲存失敗時保留內容並說明原因', async () => {
  await open(TSMC)
  vi.spyOn(api, 'createNote').mockRejectedValue(new Error('磁碟空間不足'))
  await type('textarea', '不能遺失')
  await submit('main form')
  expect(container.querySelector('main [role=alert]')?.textContent).toContain('磁碟空間不足')
  expect(container.querySelector('textarea')?.value).toBe('不能遺失')
})

it('修改收盤價後標示為手動輸入，損益跟著更新', async () => {
  await open(TSMC)
  await click('修改收盤價')
  await type('[role=dialog] input[inputmode=decimal]', '0')
  await submit('[role=dialog] form')
  expect(document.querySelector('[role=dialog] [role=alert]')?.textContent).toBe('必須大於 0')
  await type('[role=dialog] input[inputmode=decimal]', '1,000')
  await submit('[role=dialog] form')
  expect(document.querySelector('[role=dialog]')).toBeNull()
  expect(header()).toContain('1,000▲上漲358（55.76%）2026/12/31 收盤，手動輸入 修改')
  expect(cards()[0]).toContain('市值800,000')
  expect(container.querySelector('nav a[aria-current=page]')?.textContent).toBe(
    '台積電2330+71.53%',
  )
})

it('不接受未來的收盤價', async () => {
  await open(TSMC)
  await click('修改收盤價')
  await type('[role=dialog] input[type=date]', '2027-01-01')
  await submit('[role=dialog] form')
  expect(document.querySelector('[role=dialog] [role=alert]')?.textContent).toBe('不可晚於今天')
  expect(header()).toContain('2026/12/31 收盤，證交所')
})

it('賣出後還沒有新的收盤價時不計算賣出至今', async () => {
  const [price] = await api.listLatestPrices([EVERGREEN])
  if (!price) throw new Error('沒有假資料')
  vi.spyOn(api, 'listLatestPrices').mockResolvedValue([{ ...price, date: '2026-07-14' }])
  await open(EVERGREEN)
  expect(cards()[1]).toBe('賣出之後賣出價222.5目前收盤218賣出至今—')
})

it('沒有收盤價時不當成 0', async () => {
  vi.spyOn(api, 'listLatestPrices').mockResolvedValue([])
  await open(TSMC)
  expect(header()).toContain('沒有收盤價輸入')
  expect(cards()[0]).toBe(
    '未實現損益沒有收盤價，無法計算。庫存800 股均價583.00成本466,398市值—',
  )
  expect(cards()[1]).toContain('含息總損益—')
  expect(container.querySelector('nav a[aria-current=page]')?.textContent).toBe(
    '台積電2330無收盤價',
  )
})

async function mockWatch(changes: Partial<WatchEntry>) {
  const [entry] = await api.listWatchEntries(MEDIATEK)
  if (entry) vi.spyOn(api, 'listWatchEntries').mockResolvedValue([{ ...entry, ...changes }])
}

it('超過目標價時顯示已到價', async () => {
  await mockWatch({ targetPrice: '1250', nextReviewDate: '2026-12-27' })
  await open(MEDIATEK)
  expect(cards()[0]).toContain('距離目標價已到價目標價 1,250')
  expect(cards()[1]).toContain('12/27已過 4 天')
})

it('沒有設定目標價、股價與檢視日的觀察', async () => {
  await mockWatch({ targetPrice: null, priceAtAdd: null, nextReviewDate: null, reason: '' })
  await open(MEDIATEK)
  expect(cards()).toEqual([
    '距離目標價沒有設定目標價。加入時未記錄加入至今—',
    '下次檢視編輯沒有設定檢視日。',
  ])
})

it('不知道加入時股價時不判斷漲跌方向', async () => {
  await mockWatch({ priceAtAdd: null })
  await open(MEDIATEK)
  expect(cards()[0]).toContain('目標價 1,150，相差 50')
})

it('其他交易類型的說明', async () => {
  const [first] = await api.listTransactions(TSMC)
  if (!first) throw new Error('沒有假資料')
  const base: Transaction = { ...first, price: null, fee: '0', amount: '0' }
  vi.spyOn(api, 'listTransactions').mockResolvedValue([
    {
      ...base,
      id: 91,
      type: 'opening',
      eventDate: '2025-01-02',
      sharesDelta: 1000,
      amount: '50000',
    },
    {
      ...base,
      id: 92,
      type: 'stock_dividend',
      eventDate: '2025-08-01',
      sharesDelta: 100,
      perShare: '1',
    },
    { ...base, id: 93, type: 'split', eventDate: '2026-01-05', sharesDelta: 3300 },
    {
      ...base,
      id: 94,
      type: 'capital_reduction',
      eventDate: '2026-02-05',
      sharesDelta: -400,
      amount: '4000',
      fee: '10',
    },
  ])
  vi.spyOn(api, 'listNotes').mockResolvedValue([])
  vi.spyOn(api, 'listWatchEntries').mockResolvedValue([])
  await open(TSMC)
  expect(header()).toContain('期初庫存至今 728 天')
  expect(rows()).toEqual([
    '2/05減資減少 400 股，之後 4,000 股匯費 104,000',
    '1/05分割增加 3,300 股，之後 4,400 股',
    '8/01股票股利每股 1 元，配發 100 股',
    '1/02期初庫存1,000 股50,000',
  ])
  expect([...container.querySelectorAll('main h2')].map(textOf)).toEqual(['2026', '2025'])
})
