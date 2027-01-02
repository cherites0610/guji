import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api } from '@/api'
import { createMockApi } from '@/api/mock'
import { type AppDialog, closeDialog, openDialog } from '@/dialogs'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const [TSMC, MEDIATEK, EVERGREEN, UMC] = [1, 4, 6, 8]

let container: HTMLElement
let root: Root

// 每個測試使用全新的假資料
beforeEach(async () => {
  const fresh = createMockApi()
  for (const name of Object.keys(api) as (keyof typeof api)[]) {
    vi.spyOn(api, name).mockImplementation(fresh[name] as never)
  }
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  window.location.hash = ''
  await act(async () => root.render(<App />))
})

afterEach(async () => {
  await act(async () => closeDialog())
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

type Options = Omit<Extract<AppDialog, { name: 'watch' }>, 'name'>

const open = (options: Options = {}) =>
  act(async () => openDialog({ name: 'watch', ...options }))

const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')
const textOf = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll(/\s+/g, ' ').trim()
const title = () => textOf(dialog()?.querySelector('h2'))
const alerts = () => [...(dialog()?.querySelectorAll('[role=alert]') ?? [])].map(textOf)

function button(name: string) {
  const found = [...(dialog()?.querySelectorAll('button') ?? [])]
    .filter((item) => !item.closest('[hidden]'))
    .find((item) => [item.textContent, item.firstElementChild?.textContent].includes(name))
  if (!found) throw new Error(`找不到按鈕 ${name}`)
  return found
}
const click = (name: string) => act(async () => button(name).click())

/** 以欄位名稱開頭尋找輸入框 */
function input(label: string) {
  const found = [...(dialog()?.querySelectorAll('label') ?? [])].find((item) =>
    item.textContent?.startsWith(label),
  )
  const element = found && document.getElementById(found.htmlFor)
  if (!element) throw new Error(`找不到欄位 ${label}`)
  return element as HTMLInputElement
}

async function type(label: string, value: string) {
  const element = input(label)
  const prototype = Object.getPrototypeOf(element) as object
  await act(async () => {
    // 經由原型設定，React 才會視為使用者輸入
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const save = () => act(async () => dialog()?.querySelector('form')?.requestSubmit())
const hint = (label: string) =>
  textOf(document.getElementById(input(label).getAttribute('aria-describedby') ?? ''))

it('加入觀察：自動帶入最近收盤價，儲存後出現在觀察中', async () => {
  await open({ securityId: UMC })
  expect(title()).toBe('加入觀察')
  expect(input('加入日').value).toBe('2026-12-31')
  const [price] = await api.listLatestPrices([UMC])
  expect(input('加入時股價').value).toBe(price?.close)
  expect(hint('加入時股價')).toBe('2026/12/31 收盤價')
  await type('目標價', '１,０５０.5')
  await type('下次檢視日', '2027-02-01')
  await type('觀察原因', ' 等回檔 ')
  await save()
  expect(dialog()).toBeNull()
  expect(await api.listWatchEntries(UMC)).toMatchObject([
    {
      addedDate: '2026-12-31',
      priceAtAdd: price?.close,
      targetPrice: '1050.5',
      nextReviewDate: '2027-02-01',
      reason: '等回檔',
      endedDate: null,
    },
  ])
})

it('自動帶入的股價可以修改，也可以清空', async () => {
  await open({ securityId: UMC })
  await type('加入時股價', '')
  expect(hint('加入時股價')).toBeUndefined()
  await save()
  expect(await api.listWatchEntries(UMC)).toMatchObject([{ priceAtAdd: null, targetPrice: null }])
})

it('補記過去的觀察時不帶入現在的收盤價，改過的股價不受影響', async () => {
  await open({ securityId: UMC })
  await type('加入日', '2026-06-01')
  expect(input('加入時股價').value).toBe('')
  expect(hint('加入時股價')).toBe('沒有這天的收盤價，可以自己填')
  await type('加入時股價', '40')
  await type('加入日', '2026-12-31')
  expect(input('加入時股價').value).toBe('40')
})

async function pick(keyword: string) {
  await type('股票', keyword)
  await act(async () => dialog()?.querySelector<HTMLElement>('[role=option]')?.click())
}

it('沒有指定股票時先選擇，換股票後收盤價跟著換', async () => {
  await open()
  await save()
  expect(alerts()).toEqual(['請選擇股票'])
  for (const [symbol, id] of [
    ['2303', UMC],
    ['2603', EVERGREEN],
  ] as const) {
    await pick(symbol)
    expect(input('加入時股價').value).toBe((await api.listLatestPrices([id]))[0]?.close)
  }
  await type('加入時股價', '50')
  await pick('2454')
  expect(input('加入時股價').value).not.toBe('50')
  await save()
  expect(alerts()).toEqual(['這檔股票已在觀察中'])
})

it('內容不正確時標示欄位', async () => {
  await open({ securityId: UMC })
  await type('加入日', '2027-01-01')
  await save()
  expect(alerts()).toEqual(['不可晚於今天'])
  await type('加入日', '0026-12-31')
  await save()
  expect(alerts()).toEqual(['日期不正確'])
  await type('加入日', '2026-12-31')
  await type('下次檢視日', '0027-01-31')
  await save()
  expect(alerts()).toEqual(['日期不正確'])
  await type('下次檢視日', '')
  await type('目標價', '很低')
  await save()
  expect(alerts()).toEqual(['請輸入數字'])
  await type('目標價', '0')
  await save()
  expect(alerts()).toEqual(['必須大於 0'])
  expect(await api.listWatchEntries(UMC)).toEqual([])
})

it('編輯觀察：帶入原本的內容，其他欄位不變', async () => {
  const [before] = await api.listWatchEntries(MEDIATEK)
  await open({ watchEntryId: before!.id })
  expect(title()).toBe('編輯觀察')
  expect(input('加入時股價').value).toBe('1285')
  await type('目標價', '1100')
  await save()
  expect(await api.listWatchEntries(MEDIATEK)).toEqual([{ ...before, targetPrice: '1100' }])
})

it('結束後可以重新加入，原本的紀錄留著', async () => {
  const [before] = await api.listWatchEntries(MEDIATEK)
  await open({ watchEntryId: before!.id })
  await type('目標價', '1100')
  await click('結束觀察')
  expect(title()).toBe('結束觀察')
  await click('取消')
  expect(input('目標價').value).toBe('1100')

  await click('結束觀察')
  await type('結束日', '2026-10-04')
  // 表單隱藏時仍在，要送出的是後面這個
  const end = () => act(async () => input('結束日').form?.requestSubmit())
  await end()
  expect(alerts()).toEqual(['不可早於加入日'])
  await type('結束日', '2027-01-01')
  await end()
  expect(alerts()).toEqual(['不可晚於今天'])
  await type('結束日', '2026-12-20')
  await end()
  expect(dialog()).toBeNull()
  const ended = { ...before, endedDate: '2026-12-20' }
  expect(await api.listWatchEntries(MEDIATEK)).toEqual([ended])

  await open({ securityId: MEDIATEK })
  await save()
  const entries = await api.listWatchEntries(MEDIATEK)
  expect(entries).toHaveLength(2)
  expect(entries[0]).toMatchObject({ addedDate: '2026-12-31', endedDate: null })
  expect(entries[1]).toEqual(ended)
})

it('已結束的觀察可以修改，但不能再結束一次', async () => {
  const [entry] = await api.listWatchEntries(TSMC)
  await api.endWatchEntry(entry!.id, '2026-05-01')
  await open({ watchEntryId: entry!.id })
  expect(textOf(dialog())).toContain('已於 2026/5/01 結束')
  expect(() => button('結束觀察')).toThrow()
  await type('加入日', '2026-05-02')
  await save()
  expect(alerts()).toEqual(['不可晚於結束日 2026/5/01'])
  await type('加入日', '2026-05-01')
  await save()
  expect(dialog()).toBeNull()
})

it('儲存失敗時保留內容，可以再試一次', async () => {
  await open({ securityId: UMC })
  await type('觀察原因', '等回檔')
  vi.mocked(api.createWatchEntry).mockRejectedValueOnce(new Error('磁碟已滿'))
  await save()
  expect(alerts()).toHaveLength(1)
  expect(input('觀察原因').value).toBe('等回檔')
  await save()
  expect(await api.listWatchEntries(UMC)).toHaveLength(1)
})

it('開著對話框跨日時，以儲存當下的今天為準', async () => {
  await open({ securityId: UMC })
  const info = await api.getAppInfo()
  vi.mocked(api.getAppInfo).mockResolvedValue({ ...info, today: '2027-01-01' })
  await type('加入日', '2027-01-01')
  await save()
  expect(await api.listWatchEntries(UMC)).toMatchObject([{ addedDate: '2027-01-01' }])
})

it('連按兩次只加入一筆', async () => {
  await open({ securityId: UMC })
  await act(async () => {
    const form = dialog()?.querySelector('form')
    form?.requestSubmit()
    form?.requestSubmit()
  })
  expect(api.createWatchEntry).toHaveBeenCalledTimes(1)
})

it('收盤價讀取中不能儲存，讀取失敗時可以自己填', async () => {
  let fail: ((cause: Error) => void) | undefined
  vi.mocked(api.listLatestPrices).mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        fail = reject
      }),
  )
  await open({ securityId: UMC })
  expect((button('加入') as HTMLButtonElement).disabled).toBe(true)
  await act(async () => fail?.(new Error('資料庫忙碌')))
  expect((button('加入') as HTMLButtonElement).disabled).toBe(false)
  expect(hint('加入時股價')).toBe('讀不到收盤價，可以自己填')
})

it('觀察不存在時說明', async () => {
  await open({ watchEntryId: 999 })
  expect(title()).toBe('無法開啟觀察')
})
