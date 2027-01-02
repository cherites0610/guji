import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '@/api'
import { createMockApi } from '@/api/mock'
import { refreshData } from '@/lib/use-api'
import { App } from './app'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let container: HTMLElement
let root: Root

beforeEach(() => {
  window.location.hash = ''
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

const title = () => container.querySelector('h1')?.textContent
const render = () => act(async () => root.render(<App />))

it('每個畫面都能開啟', async () => {
  await render()
  expect(title()).toBe('總覽')
  for (const [link, expected] of [
    ['設定', '設定'],
    ['台積電2330+11.15%', '台積電 2330'],
    ['所有筆記', '所有筆記'],
    ['寫筆記', '寫筆記'],
  ] as const) {
    const anchor = [...container.querySelectorAll('a')].find((item) => item.textContent === link)
    await act(async () => {
      const changed = new Promise((resolve) => {
        window.addEventListener('hashchange', resolve, { once: true })
      })
      anchor?.click()
      await changed
    })
    expect(title()).toBe(expected)
  }
})

it('左側清單依狀態分組', async () => {
  await render()
  const groups = [...container.querySelectorAll('nav section')].map((group) => [
    group.querySelector('h2')?.textContent,
    [...group.querySelectorAll('a')].map((link) => link.textContent),
  ])
  expect(groups).toEqual([
    ['持有中3', ['台積電2330+11.15%', '元大台灣500050+6.40%', '中華電2412−1.82%']],
    ['觀察中2', ['聯發科2454距目標 4.2%', '台達電2308距目標 9.7%']],
    ['已出清1', ['長榮2603']],
  ])
})

it('只有筆記或已結束觀察的股票列在其他', async () => {
  const [security] = await api.listMySecurities()
  vi.spyOn(api, 'listMySecurities').mockResolvedValue(security ? [security] : [])
  vi.spyOn(api, 'listTransactions').mockResolvedValue([])
  const [entry] = await api.listWatchEntries()
  const ended = entry && security && { ...entry, securityId: security.id, endedDate: '2026-12-01' }
  vi.spyOn(api, 'listWatchEntries').mockResolvedValue(ended ? [ended] : [])
  await render()
  expect(container.querySelector('nav section')?.textContent).toBe('其他1台積電2330')
})

it('沒有資料時顯示第一次使用', async () => {
  const empty = createMockApi('empty')
  vi.spyOn(api, 'listMySecurities').mockImplementation(empty.listMySecurities)
  await render()
  expect(title()).toBe('從第一檔股票開始')
})

it('資料庫無法開啟時說明原因，不顯示其他內容', async () => {
  const info = await api.getAppInfo()
  const startupError = '資料庫版本比程式支援的版本新，請更新股記'
  vi.spyOn(api, 'getAppInfo').mockResolvedValue({ ...info, startupError })
  await render()
  expect(container.querySelector('[role=alert]')?.textContent).toContain(startupError)
  expect(container.querySelector('nav')).toBeNull()
})

it('股票不存在時說明原因', async () => {
  window.location.hash = '#/stocks/999'
  await render()
  expect(container.querySelector('[role=alert]')?.textContent).toContain('資料不存在')
})

it('寫入後重新讀取畫面上的資料', async () => {
  await render()
  vi.spyOn(api, 'listMySecurities').mockResolvedValue([])
  await act(async () => refreshData())
  expect(container.querySelector('nav section')).toBeNull()
})

it('重新讀取失敗時保留畫面，清單顯示原因', async () => {
  await render()
  vi.spyOn(api, 'getAppInfo').mockRejectedValue(new Error('讀取失敗'))
  vi.spyOn(api, 'listTransactions').mockRejectedValue(new Error('讀取失敗'))
  await act(async () => refreshData())
  expect(title()).toBe('總覽')
  expect(container.querySelector('nav [role=alert]')?.textContent).toContain('無法讀取股票清單')
})
