import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api } from '@/api'
import { createMockApi } from '@/api/mock'
import { type AppDialog, closeDialog, openDialog } from '@/dialogs'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const [TSMC, UMC] = [1, 8]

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

type Options = Omit<Extract<AppDialog, { name: 'security' }>, 'name'>

const open = (options: Options = {}) =>
  act(async () => openDialog({ name: 'security', ...options }))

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
const isSelected = (name: string) => button(name).dataset.state === 'on'

it('新增後可以直接加入觀察', async () => {
  await open()
  expect(title()).toBe('手動新增股票')
  expect([isSelected('上市'), isSelected('股票')]).toEqual([true, true])
  await click('上櫃')
  await click('債券 ETF')
  await type('代號', ' ００９９９b ')
  await type('名稱', ' 範例債 ')
  await save()
  expect(title()).toBe('已新增範例債')
  const [added] = await api.searchSecurities('00999B')
  expect(added).toMatchObject({
    market: 'TPEX',
    symbol: '00999B',
    name: '範例債',
    type: 'bond_etf',
  })
  await click('加入觀察')
  expect(title()).toBe('加入觀察')
  expect(dialog()?.textContent).toContain('範例債 00999B')
})

it('新增後可以記一筆買進，也可以先不用', async () => {
  await open()
  await type('代號', '9999')
  await type('名稱', '範例科技')
  await save()
  await click('記一筆買進')
  expect(title()).toBe('新增交易')
  expect(isSelected('買進')).toBe(true)
  expect(input('股票').value).toBe('範例科技 9999')

  await act(async () => closeDialog())
  await open()
  await type('代號', '9998')
  await type('名稱', '範例電子')
  await save()
  await click('先不用')
  expect(dialog()).toBeNull()
})

it('必填與重複的錯誤顯示在欄位下方，修改後消失', async () => {
  await open()
  await type('代號', '2330')
  await save()
  expect(alerts()).toEqual(['此欄位必填'])
  await type('名稱', '台積電')
  expect(alerts()).toEqual([])
  await save()
  expect(alerts()).toEqual(['這檔股票已存在'])
  expect(input('代號').getAttribute('aria-invalid')).toBe('true')
  await type('代號', '')
  await save()
  expect(alerts()).toEqual(['此欄位必填'])
  // 同一個代號在另一個市場是不同的股票
  await type('代號', '2330')
  await click('上櫃')
  await save()
  expect(title()).toBe('已新增台積電')
})

it('連按兩次只新增一檔', async () => {
  await open()
  await type('代號', '9999')
  await type('名稱', '範例科技')
  await act(async () => {
    const form = dialog()?.querySelector('form')
    form?.requestSubmit()
    form?.requestSubmit()
  })
  expect(api.createSecurity).toHaveBeenCalledTimes(1)
})

it('儲存失敗時保留輸入的內容', async () => {
  vi.mocked(api.createSecurity).mockRejectedValueOnce(new Error('磁碟空間不足'))
  await open()
  await type('代號', '9999')
  await type('名稱', '範例科技')
  await save()
  expect(alerts()).toEqual(['磁碟空間不足'])
  expect(input('代號').value).toBe('9999')
  await save()
  expect(title()).toBe('已新增範例科技')
})

it('修改類型後試算的證交稅改變，已記錄的交易不變', async () => {
  const sell = async () => {
    await act(async () =>
      openDialog({ name: 'transaction', securityId: TSMC, transactionType: 'sell' }),
    )
    await type('股數', '300')
    await type('成交單價', '648')
    const tax = input('證交稅').value
    await act(async () => closeDialog())
    return tax
  }
  const before = await api.listTransactions()
  expect(await sell()).toBe('583')

  await act(async () => {
    window.location.hash = `#/stocks/${TSMC}`
    window.dispatchEvent(new Event('hashchange'))
  })
  await act(async () =>
    document.querySelector<HTMLElement>('[aria-label="修改股票"]')?.click(),
  )
  expect(title()).toBe('修改股票')
  expect(dialog()?.textContent).toContain('上市 2330')
  await click('ETF')
  await type('名稱', '台積電測試')
  await save()
  expect(dialog()).toBeNull()
  expect(document.querySelector('h1')?.textContent).toBe('台積電測試 2330')
  expect(await sell()).toBe('194')
  expect(await api.listTransactions()).toEqual(before)

  await open({ securityId: TSMC })
  expect(isSelected('ETF')).toBe(true)
  await click('債券 ETF')
  await save()
  expect(await sell()).toBe('0')
})

it('名稱清空時不能儲存', async () => {
  await open({ securityId: UMC })
  await type('名稱', ' ')
  await save()
  expect(alerts()).toEqual(['此欄位必填'])
})

it('股票不存在時說明', async () => {
  await open({ securityId: 999 })
  expect(title()).toBe('無法修改股票')
  expect(alerts()).toHaveLength(1)
})
