import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api } from '@/api'
import { createMockApi } from '@/api/mock'
import { closeDialog, openDialog } from '@/dialogs'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let container: HTMLElement
let root: Root
/** 模擬關閉視窗，等所有畫面存檔完成 */
let closeWindow: () => Promise<unknown>

// 每個測試使用全新的假資料
beforeEach(async () => {
  const fresh = createMockApi()
  for (const name of Object.keys(api) as (keyof typeof api)[]) {
    vi.spyOn(api, name).mockImplementation(fresh[name] as never)
  }
  const handlers = new Set<() => Promise<void>>()
  vi.mocked(api.onBeforeClose).mockImplementation((handler) => {
    handlers.add(handler)
    return () => handlers.delete(handler)
  })
  closeWindow = () => Promise.all([...handlers].map((handler) => handler()))
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  window.location.hash = '#/settings'
  await act(async () => root.render(<App />))
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  window.location.hash = ''
  vi.restoreAllMocks()
})

const textOf = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll(/\s+/g, ' ').trim()
const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')

function section(title: string) {
  const found = [...container.querySelectorAll('main section')].find(
    (item) => textOf(item.querySelector('h2')) === title,
  )
  if (!found) throw new Error(`找不到 ${title}`)
  return found
}
const rows = (title: string) => [...section(title).querySelectorAll('li')].map(textOf)
const alerts = () => [...document.querySelectorAll('[role=alert]')].map(textOf)

function button(name: string) {
  const found = [...(dialog() ?? container).querySelectorAll('button')].find(
    (item) => textOf(item) === name,
  )
  if (!found) throw new Error(`找不到按鈕 ${name}`)
  return found
}
const click = (name: string) => act(async () => button(name).click())

function input(label: string) {
  const found = [...(dialog() ?? container).querySelectorAll('label')].find(
    (item) => textOf(item) === label,
  )
  return document.getElementById(found?.htmlFor ?? '') as HTMLInputElement
}
/** 欄位左側的訊息 */
const message = (label: string) =>
  textOf(document.getElementById(`${input(label).id}-message`))

async function type(label: string, value: string) {
  const element = input(label)
  await act(async () => {
    element.focus()
    // 經由原型設定，React 才會視為使用者輸入
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const blur = (label: string) => act(async () => input(label).blur())
const press = (label: string, key: string) =>
  act(async () => input(label).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })))

const account = async () => (await api.listAccounts())[0]

it('顯示目前的設定、更新日期與失敗狀態', () => {
  expect(input('手續費折扣').value).toBe('6')
  expect(input('整股最低手續費').value).toBe('20')
  expect(input('零股最低手續費').value).toBe('1')
  expect(rows('收盤價')).toEqual([
    '上市臺灣證券交易所截至 2026/12/31',
    '上櫃證券櫃檯買賣中心截至 2026/12/30，這次更新失敗無法連線到證券櫃檯買賣中心',
    '每次開啟股記時自動更新失敗時沿用上次的價格立即更新',
  ])
  expect(rows('備份')[0]).toBe('備份到檔案上次備份：2026/12/28立即備份')
  expect(textOf(section('關於'))).toContain('以 GPL-3.0 授權的開源軟體')
  expect(textOf(section('關於'))).toContain('政府資料開放授權條款第 1 版')
})

it('離開欄位或按 Enter 時儲存，已記錄的交易不變', async () => {
  const transactions = await api.listTransactions()
  await type('手續費折扣', '６.5')
  await blur('手續費折扣')
  expect(input('手續費折扣').value).toBe('6.5')
  expect(message('手續費折扣')).toBe('已儲存')
  await type('零股最低手續費', '10')
  await press('零股最低手續費', 'Enter')
  expect(await account()).toMatchObject({
    feeRate: '0.001425',
    feeDiscount: '0.65',
    minFee: '20',
    minFeeOdd: '10',
  })
  expect(await api.listTransactions()).toEqual(transactions)
})

it('沒有修改時不儲存，按 Esc 恢復原本的設定', async () => {
  await act(async () => input('手續費折扣').focus())
  await blur('手續費折扣')
  await type('手續費折扣', '3')
  await press('手續費折扣', 'Escape')
  expect(input('手續費折扣').value).toBe('6')
  await blur('手續費折扣')
  expect(api.updateAccount).not.toHaveBeenCalled()
})

it('不合理的數字不儲存，並保留輸入的內容', async () => {
  for (const [value, error] of [
    ['65', '請填 0 到 10，例如 65 折填 6.5'],
    ['-1', '請輸入數字，且不可為負數'],
    ['', '請輸入數字，且不可為負數'],
  ] as const) {
    await type('手續費折扣', value)
    await blur('手續費折扣')
    expect(message('手續費折扣')).toBe(error)
    expect(input('手續費折扣').value).toBe(value)
    expect(input('手續費折扣').getAttribute('aria-invalid')).toBe('true')
  }
  expect(api.updateAccount).not.toHaveBeenCalled()
  await type('手續費折扣', '10')
  expect(message('手續費折扣')).toBe('')
  await blur('手續費折扣')
  expect((await account())?.feeDiscount).toBe('1')
})

it('第一個欄位還在儲存時修改第二個，不會互相蓋掉', async () => {
  const update = vi.mocked(api.updateAccount).getMockImplementation()
  let finish: (() => void) | undefined
  vi.mocked(api.updateAccount).mockImplementationOnce(async (id, value) => {
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    if (!update) throw new Error('沒有假資料')
    return update(id, value)
  })
  await type('整股最低手續費', '15')
  await blur('整股最低手續費')
  await type('零股最低手續費', '5')
  await blur('零股最低手續費')
  await act(async () => finish?.())
  expect(await account()).toMatchObject({ minFee: '15', minFeeOdd: '5' })
})

it('修改折扣後，之後的試算使用新的折扣', async () => {
  const fee = async () => {
    await act(async () =>
      openDialog({ name: 'transaction', securityId: 1, transactionType: 'buy' }),
    )
    await type('股數', '1000')
    await type('成交單價', '100')
    const { value } = input('手續費')
    await act(async () => closeDialog())
    return value
  }
  expect(await fee()).toBe('85')
  await type('手續費折扣', '10')
  await blur('手續費折扣')
  expect(await fee()).toBe('142')
})

it('用快速鍵換頁時也儲存', async () => {
  await type('手續費折扣', '5')
  await act(async () => {
    window.location.hash = '#/notes'
    window.dispatchEvent(new Event('hashchange'))
  })
  expect((await account())?.feeDiscount).toBe('0.5')
})

it('還原後捨棄沒存成功的輸入，不寫進還原的資料', async () => {
  await type('手續費折扣', '65')
  await blur('手續費折扣')
  vi.mocked(api.updateAccount).mockRejectedValueOnce(new Error('磁碟空間不足'))
  await type('整股最低手續費', '15')
  await blur('整股最低手續費')
  await click('選擇檔案')
  await click('還原')
  expect([input('手續費折扣').value, message('手續費折扣')]).toEqual(['6', ''])
  expect([input('整股最低手續費').value, message('整股最低手續費')]).toEqual(['20', ''])
  await act(async () => closeWindow())
  expect(await account()).toMatchObject({ feeDiscount: '0.6', minFee: '20' })
})

it('關閉視窗前儲存還在輸入的設定', async () => {
  await type('整股最低手續費', '15')
  await act(async () => closeWindow())
  expect((await account())?.minFee).toBe('15')
  await type('整股最低手續費', '二十')
  // 存不了時讓關閉視窗的流程知道
  await act(async () => expect(closeWindow()).rejects.toThrow('請輸入數字'))
})

it('儲存失敗時顯示原因，可以再試一次', async () => {
  vi.mocked(api.updateAccount).mockRejectedValueOnce(new Error('磁碟空間不足'))
  await type('整股最低手續費', '15')
  await blur('整股最低手續費')
  expect(message('整股最低手續費')).toBe('磁碟空間不足')
  await press('整股最低手續費', 'Enter')
  expect((await account())?.minFee).toBe('15')
})

it('立即更新收盤價，更新期間不能再按', async () => {
  let finish: (() => void) | undefined
  const update = vi.mocked(api.updateMarket).getMockImplementation()
  vi.mocked(api.updateMarket).mockImplementation(async () => {
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    return update?.() ?? []
  })
  await click('立即更新')
  expect(button('更新中…').disabled).toBe(true)
  await act(async () => finish?.())
  expect(button('立即更新').disabled).toBe(false)
  expect(rows('收盤價')[1]).toBe('上櫃證券櫃檯買賣中心截至 2026/12/31')
})

it('備份後顯示檔案位置與日期，取消選檔時不變', async () => {
  vi.mocked(api.createBackup).mockResolvedValueOnce(null)
  await click('立即備份')
  expect(rows('備份')[0]).toContain('上次備份：2026/12/28')
  await click('立即備份')
  expect(rows('備份')[0]).toContain('上次備份：2026/12/31')
  expect(textOf(section('備份'))).toContain('已備份到 D:\\備份\\guji-2026-12-31.db')
})

it('還原前要確認，還原後畫面更新', async () => {
  await type('整股最低手續費', '15')
  await blur('整股最低手續費')
  await click('選擇檔案')
  expect(textOf(dialog())).toContain('D:\\備份\\guji-2026-12-28.db')
  await click('取消')
  expect(dialog()).toBeNull()
  expect(api.restoreBackup).not.toHaveBeenCalled()

  await click('選擇檔案')
  await click('還原')
  expect(dialog()).toBeNull()
  expect(api.restoreBackup).toHaveBeenCalledWith('D:\\備份\\guji-2026-12-28.db')
  expect(input('整股最低手續費').value).toBe('20')
  expect(message('整股最低手續費')).toBe('')
  expect(textOf(section('備份'))).toContain('已從 D:\\備份\\guji-2026-12-28.db 還原')
})

it('取消選檔時不詢問，還原失敗時說明原因', async () => {
  vi.mocked(api.chooseBackup).mockResolvedValueOnce(null)
  await click('選擇檔案')
  expect(dialog()).toBeNull()
  vi.mocked(api.restoreBackup).mockRejectedValueOnce(new Error('這不是股記的備份'))
  await click('選擇檔案')
  await click('還原')
  expect(alerts()).toEqual(['這不是股記的備份'])
  expect(button('還原').disabled).toBe(false)
})

it('查看原始碼', async () => {
  vi.mocked(api.openSourceCode).mockResolvedValueOnce()
  await click('查看原始碼')
  expect(api.openSourceCode).toHaveBeenCalledOnce()
  vi.mocked(api.openSourceCode).mockRejectedValueOnce(new Error('失敗'))
  await click('查看原始碼')
  expect(alerts()).toEqual(['無法開啟瀏覽器，原始碼在 https://github.com/cherites0610/guji'])
})
