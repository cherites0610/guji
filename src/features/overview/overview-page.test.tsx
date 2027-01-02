import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api, type LatestPrice, type WatchEntry } from '@/api'
import { createMockApi } from '@/api/mock'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let container: HTMLElement
let root: Root
let fresh: typeof api

beforeEach(() => {
  fresh = createMockApi()
  for (const name of Object.keys(api) as (keyof typeof api)[]) {
    vi.spyOn(api, name).mockImplementation(fresh[name] as never)
  }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

async function open() {
  window.location.hash = '#/'
  await act(async () => root.render(<App />))
}

const textOf = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll(/\s+/g, ' ').trim()
const header = () => textOf(container.querySelector('main header'))
const cards = () => [...container.querySelectorAll('aside section')].map(textOf)
const holdings = () =>
  [...container.querySelectorAll('tbody tr')].map((row) => [...row.children].map(textOf).join(' '))
const notes = () => [...container.querySelectorAll('main li')].map(textOf)

/** 改寫最新收盤價，傳回 null 代表沒有收盤價 */
function mockPrices(change: (price: LatestPrice) => LatestPrice | null) {
  vi.mocked(api.listLatestPrices).mockImplementation(async (ids) =>
    (await fresh.listLatestPrices(ids)).flatMap((price) => change(price) ?? []),
  )
}

it('和草圖一致', async () => {
  await open()
  expect(header()).toBe('總市值834,450成本 773,235，以 2026/12/31 收盤價計算新增交易')
  expect(holdings()).toEqual([
    '台積電2330 800 583.00 648 518,400 +52,002+11.15%',
    '元大台灣500050 3,000 60.01 63.85 191,550 +11,521+6.40%',
    '中華電2412 1,000 126.81 124.5 124,500 −2,308−1.82%',
  ])
  expect(cards()).toEqual([
    '未實現損益+61,215+7.92%',
    '已實現損益+38,244累計股利12,480含息總損益+111,939',
    '該檢視了台達電過了 4 天等回到目標價再評估' +
      '聯發科1/05產品線完整，但目前價格偏高，想等回檔再買。台積電1/15',
    '觀察中聯發科距目標 4.2%台達電距目標 9.7%',
  ])
  expect(notes()).toEqual([
    '12/20先不急著買聯發科，研究離目標價還有一段。等下一次月營收出來，再決定要不要調整目標。',
    '12/06明年的配置想法一般筆記單一個股的比重偏高，明年新投入的資金先放 0050，慢慢把比例拉回來。#資產配置',
    '11/15法說會後的想法台積電，研究成長動能還在，但市場預期也拉高了。' +
      '剩下的部位先不動，下次檢視時看營收有沒有跟上。 …#法說會#半導體',
  ])
  expect(container.querySelector('tbody a')?.getAttribute('href')).toBe('#/stocks/1')
})

it('該檢視了：今天到期、30 天內與更久之後', async () => {
  const dates = ['2027-01-30', '2026-12-31', '2027-01-31']
  vi.mocked(api.listWatchEntries).mockImplementation(async () =>
    (await fresh.listWatchEntries()).map(
      (watch, index): WatchEntry => ({ ...watch, nextReviewDate: dates[index] ?? null }),
    ),
  )
  await open()
  const card = cards().find((text) => text?.startsWith('該檢視了'))
  expect(card).toMatch(/^該檢視了聯發科今天.*台達電1\/30.*$/)
  expect(card).not.toContain('台積電')
})

it('部分持股沒有收盤價時標示，不當成 0', async () => {
  mockPrices((price) => (price.securityId === 1 ? null : price))
  await open()
  expect(header()).toContain(
    '總市值316,050成本 773,235，以 2026/12/31 收盤價計算，市值不含沒有收盤價的 1 檔',
  )
  expect(holdings()[0]).toBe('台積電2330 800 583.00 — — —')
  expect(cards()[0]).toBe('未實現損益+9,213+3.00%不含沒有收盤價的 1 檔')
})

it('完全沒有收盤價時不顯示金額', async () => {
  mockPrices(() => null)
  await open()
  expect(header()).toContain('總市值—成本 773,235，市值不含沒有收盤價的 3 檔')
  expect(cards()[0]).toBe('未實現損益沒有收盤價，無法計算。')
  expect(cards()[1]).toContain('含息總損益—')
})

it('收盤價日期較舊的股票另外標示', async () => {
  mockPrices((price) => (price.securityId === 3 ? { ...price, date: '2026-12-30' } : price))
  await open()
  expect(header()).toContain('以 2026/12/31 收盤價計算')
  expect(holdings()[2]).toContain('124.512/30')
  expect(holdings()[0]).not.toContain('12/31')
})

it('沒有持股時市值為 0', async () => {
  vi.mocked(api.listTransactions).mockResolvedValue([])
  await open()
  expect(header()).toBe('總市值0目前沒有持股新增交易')
  expect(container.querySelector('table')).toBeNull()
})
