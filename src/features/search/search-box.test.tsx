import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api } from '@/api'
import { createMockApi } from '@/api/mock'
import { closeDialog } from '@/dialogs'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let container: HTMLElement
let root: Root

beforeEach(async () => {
  const fresh = createMockApi()
  for (const name of Object.keys(api) as (keyof typeof api)[]) {
    vi.spyOn(api, name).mockImplementation(fresh[name] as never)
  }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  window.location.hash = '#/'
  await act(async () => root.render(<App />))
})

afterEach(async () => {
  await act(async () => closeDialog())
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

const input = () => container.querySelector<HTMLInputElement>('input[type=search]')!
const popup = () => container.querySelector('[aria-label=搜尋結果]')
const groups = () =>
  [...(popup()?.querySelectorAll('section') ?? [])].map((group) => [
    group.querySelector('h2')?.textContent,
    ...[...group.querySelectorAll('li')].map((row) => row.textContent),
  ])

async function search(query: string) {
  await act(async () => {
    input().focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input(), query)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const click = (name: string) =>
  act(async () =>
    [...document.querySelectorAll('button')]
      .find((button) => (button.getAttribute('aria-label') ?? button.textContent) === name)
      ?.click(),
  )

it('以代號搜尋，分成我的股票與其他股票', async () => {
  await search('23')
  expect(groups()).toEqual([
    ['我的股票', '台積電2330持有中', '台達電2308觀察中'],
    ['其他股票', '聯電2303觀察買進', '鴻海2317觀察買進', '廣達2382觀察買進'],
  ])
})

it('以名稱搜尋，代號完全相同的排最前面', async () => {
  await search(' 台 ')
  expect(groups()).toEqual([
    ['我的股票', '台積電2330持有中', '元大台灣500050持有中', '台達電2308觀察中'],
  ])
  await search('2308')
  expect(groups()).toEqual([['我的股票', '台達電2308觀察中']])
})

it('點我的股票開啟個股頁，並清空搜尋', async () => {
  await search('長榮')
  await act(async () => popup()?.querySelector('button')?.click())
  expect(window.location.hash).toBe('#/stocks/6')
  expect(input().value).toBe('')
  expect(popup()).toBeNull()
})

it('按 Enter 開啟第一個結果', async () => {
  await search('台達')
  await act(async () => container.querySelector<HTMLFormElement>('form')?.requestSubmit())
  expect(window.location.hash).toBe('#/stocks/5')
})

it('結果還沒回來時按 Enter，開啟符合目前輸入的股票', async () => {
  await search('台積')
  vi.mocked(api.searchSecurities).mockReturnValue(new Promise(() => {}))
  await search('台達')
  await act(async () => container.querySelector<HTMLFormElement>('form')?.requestSubmit())
  expect(window.location.hash).toBe('#/stocks/5')
})

it('注音選字途中不搜尋，選完才顯示結果', async () => {
  await act(async () => {
    input().focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input(), 'ㄊㄞ')
    input().dispatchEvent(
      Object.assign(new Event('input', { bubbles: true }), { isComposing: true }),
    )
  })
  expect(input().value).toBe('ㄊㄞ')
  expect(popup()).toBeNull()
  await search('台達')
  expect(groups()).toEqual([['我的股票', '台達電2308觀察中']])
})

it.each([
  ['觀察鴻海', '加入觀察'],
  ['買進鴻海', '新增交易'],
])('其他股票可直接%s，關閉後焦點回到搜尋框', async (button, title) => {
  await search('鴻海')
  await click(button)
  expect(document.querySelector('[role=dialog] h2')?.textContent).toBe(title)
  expect(popup()).toBeNull()
  await act(async () => closeDialog())
  await act(async () => new Promise((resolve) => setTimeout(resolve)))
  expect(document.activeElement).toBe(input())
})

it('找不到時可手動新增股票', async () => {
  await search('不存在')
  expect(popup()?.textContent).toContain('找不到「不存在」')
  await click('手動新增股票')
  expect(document.querySelector('[role=dialog] h2')?.textContent).toBe('手動新增股票')
})

it('按 Esc 或離開搜尋框時關閉結果', async () => {
  await search('23')
  await act(async () => input().blur())
  expect(popup()).toBeNull()
  await act(async () => input().focus())
  expect(popup()).not.toBeNull()
  await act(async () =>
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  )
  expect(popup()).toBeNull()
  expect(input().value).toBe('')
})
