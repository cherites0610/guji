import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api } from '@/api'
import { createMockApi } from '@/api/mock'
import { closeDialog } from '@/dialogs'
import { refreshData } from '@/lib/use-api'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let container: HTMLElement
let root: Root

// 每個測試使用全新的空白資料
beforeEach(() => {
  const fresh = createMockApi('empty')
  for (const name of Object.keys(api) as (keyof typeof api)[]) {
    vi.spyOn(api, name).mockImplementation(fresh[name] as never)
  }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  window.location.hash = ''
})

afterEach(async () => {
  await act(async () => closeDialog())
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

const render = () => act(async () => root.render(<App />))
const textOf = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll(/\s+/g, ' ').trim()
const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')
const main = () => textOf(container.querySelector('main'))

const click = (name: string) =>
  act(async () => {
    const found = [...(dialog() ?? container).querySelectorAll('button')].find((item) =>
      textOf(item)?.startsWith(name),
    )
    if (!found) throw new Error(`找不到按鈕 ${name}`)
    found.click()
  })

it('三個入口開啟對應的對話框', async () => {
  await render()
  const isSelected = (name: string) =>
    [...(dialog()?.querySelectorAll('button') ?? [])].find((item) => textOf(item) === name)?.dataset
      .state === 'on'
  await click('我已經有持股')
  expect(isSelected('其他')).toBe(true)
  expect(textOf(dialog())).toContain('期初庫存')
  await act(async () => closeDialog())
  await click('記一筆買進')
  expect(isSelected('買進')).toBe(true)
  await act(async () => closeDialog())
  await click('觀察一檔股票')
  expect(textOf(dialog()?.querySelector('h2'))).toBe('加入觀察')
})

it('顯示目前的折扣', async () => {
  await render()
  expect(main()).toContain('手續費目前以沒有折扣試算。設定你的折扣')
  expect(main()).not.toContain('重試')
  await act(async () => root.unmount())

  root = createRoot(container)
  const [account] = await api.listAccounts()
  if (!account) throw new Error('沒有帳戶')
  await api.updateAccount(account.id, { ...account, feeDiscount: '0.65' })
  await render()
  expect(main()).toContain('手續費目前以 6.5 折試算。')
})

it('新增第一檔股票後進入總覽', async () => {
  await render()
  const [security] = await api.searchSecurities('2330')
  if (!security) throw new Error('找不到股票')
  await act(async () => {
    await api.createWatchEntry({
      securityId: security.id,
      addedDate: '2026-12-31',
      reason: '',
      priceAtAdd: null,
      targetPrice: null,
      nextReviewDate: null,
    })
    refreshData()
  })
  expect(container.querySelector('h1')?.textContent).toBe('總覽')
})

it('沒有股票清單時說明原因，可以重試或手動新增', async () => {
  const error = '無法連線，請檢查網路'
  const offline = [
    { market: 'TWSE', dataDate: null, error },
    { market: 'TPEX', dataDate: null, error },
  ] as const
  const online = vi.mocked(api.getMarketStatus).getMockImplementation()
  if (!online) throw new Error('沒有假資料')
  vi.mocked(api.getMarketStatus).mockResolvedValue([...offline])
  vi.mocked(api.updateMarket).mockResolvedValueOnce([...offline])
  await render()
  const alert = () => textOf(container.querySelector('main [role=alert]'))
  expect(alert()).toContain('還沒有上市、上櫃股票清單')
  // 兩個市場原因相同時只顯示一次
  expect(alert()?.split(error)).toHaveLength(2)

  await click('手動新增股票')
  expect(textOf(dialog()?.querySelector('h2'))).toBe('手動新增股票')
  await act(async () => closeDialog())

  await click('重試')
  expect(alert()).toContain(error)
  vi.mocked(api.getMarketStatus).mockImplementation(online)
  await click('重試')
  expect(alert()).toBeUndefined()
  expect(main()).not.toContain('重試')
})

it('還沒下載過時不說是連線失敗，只缺一個市場時說明是哪個', async () => {
  vi.mocked(api.getMarketStatus).mockResolvedValue([
    { market: 'TWSE', dataDate: '2026-12-31', error: null },
    { market: 'TPEX', dataDate: null, error: null },
  ])
  await render()
  expect(container.querySelector('main [role=alert]')).toBeNull()
  expect(main()).toContain('還沒有上櫃股票清單，暫時搜尋不到上櫃股票')
  expect(main()).toContain('清單要從網路下載')
  await click('下載')
  expect(api.updateMarket).toHaveBeenCalledOnce()
})
