import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api } from '@/api'
import { createMockApi } from '@/api/mock'
import { type AppDialog, closeDialog, openDialog } from '@/dialogs'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const [TSMC, CHT, EVERGREEN, UMC] = [1, 3, 6, 8]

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

type Options = Omit<Extract<AppDialog, { name: 'transaction' }>, 'name'>

const open = (options: Options = {}) =>
  act(async () => openDialog({ name: 'transaction', ...options }))

const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')
const textOf = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll(/\s+/g, ' ').trim()
const title = () => textOf(dialog()?.querySelector('h2'))
const summary = () =>
  [...(dialog()?.querySelectorAll('[aria-label=試算結果] dt') ?? [])].map(
    (name) => `${textOf(name)} ${textOf(name.nextElementSibling)}`,
  )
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

const press = (label: string, key: string) =>
  act(async () =>
    input(label).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })),
  )

const options = () => [...(dialog()?.querySelectorAll('[role=option]') ?? [])].map(textOf)

const save = () => act(async () => dialog()?.querySelector('form')?.requestSubmit())

it('賣出：和草圖一致，儲存後寫入檢討', async () => {
  await open({ securityId: TSMC })
  expect(title()).toBe('新增交易')
  await click('賣出')
  expect(input('股票').value).toBe('台積電 2330')
  await type('股數，庫存 800', '300')
  await type('成交單價', '648')
  expect(input('手續費').value).toBe('166')
  expect(input('證交稅').value).toBe('583')
  expect(textOf(dialog())).toContain('依手續費 6 折試算，可依對帳單修改。')
  expect(textOf(dialog())).toContain('4/09回到目標價以下，長期需求沒有改變，願意放三年。')
  expect(summary()).toEqual([
    '成交金額 194,400',
    '手續費 166',
    '證交稅 583',
    '實收金額 193,651',
    '庫存 500 股',
    '均價 583.00',
    '這筆損益 +18,752',
  ])
  await type('賣出檢討', '> 640 就賣')
  await save()
  expect(dialog()).toBeNull()
  const saved = (await api.listTransactions(TSMC)).at(-1)
  expect(saved).toMatchObject({ sharesDelta: -300, amount: '194400', fee: '166', tax: '583' })
  const [note] = await api.listNotes({ securityId: TSMC, type: 'sell_review' })
  expect(note).toMatchObject({ transactionId: saved?.id, body: '\\> 640 就賣' })
})

it('分割：和草圖一致，可換其他類型', async () => {
  await open({ securityId: TSMC })
  await click('其他')
  await click('分割')
  expect(input('分割前股數').value).toBe('800')
  await type('分割後股數', '3200')
  expect(textOf(dialog())).toContain('1 股拆成 4 股時，800 股會變成 3,200 股。')
  expect(summary()).toEqual([
    '股數增減 +2,400 股',
    '折發現金 0',
    '庫存 3,200 股',
    '均價 145.75',
    '原本均價 583.00',
  ])
  await click('換其他類型')
  await click('減資')
  expect(input('減資後股數').value).toBe('3200')
})

it('手動改過的費用會標示，可重新試算', async () => {
  await open({ securityId: TSMC, transactionType: 'sell' })
  await type('股數', '300')
  await type('成交單價', '648')
  await type('手續費', '150')
  await type('股數', '200')
  expect(input('手續費').value).toBe('150')
  expect(input('證交稅').value).toBe('388')
  expect(textOf(dialog())).toContain('手續費已手動修改，不會自動更新。')
  await click('重新試算')
  expect(input('手續費').value).toBe('110')
})

it('看過其他類型再回來，輸入的內容不變', async () => {
  await open({ securityId: TSMC, transactionType: 'sell' })
  await type('手續費', '150')
  await click('其他')
  await click('賣出')
  expect(input('手續費').value).toBe('150')
  await click('其他')
  await click('分割')
  await type('不足一股折發的現金', '6')
  await click('換其他類型')
  await click('分割')
  expect(input('不足一股折發的現金').value).toBe('6')
})

it('理由有格式時，提醒修改後會變成純文字', async () => {
  const hint = '在這裡修改會變成純文字'
  await open({ transactionId: 3 })
  expect(textOf(dialog())).not.toContain(hint)
  await act(async () => closeDialog())
  const notes = await api.listNotes({ securityId: TSMC, type: 'buy_reason' })
  const note = notes.find((row) => row.transactionId === 3)
  if (!note) throw new Error('找不到理由')
  await api.updateNote(note.id, { ...note, body: '**營收**成長' })
  await open({ transactionId: 3 })
  expect(input('買進理由').value).toBe('營收成長')
  expect(textOf(dialog())).toContain(hint)
})

it('無法搜尋股票時說明原因', async () => {
  await open()
  vi.mocked(api.searchSecurities).mockRejectedValue(new Error('資料庫無法讀取'))
  await type('股票', '23')
  expect(alerts()).toEqual(['無法搜尋：資料庫無法讀取'])
})

it('賣超時說明原因且不能儲存', async () => {
  await open({ securityId: TSMC, transactionType: 'sell' })
  await type('股數', '900')
  await type('成交單價', '648')
  expect(alerts()).toEqual(['2026/12/31 賣出 900 股時，庫存只有 800 股'])
  expect(button('儲存').disabled).toBe(true)
  await save()
  expect(api.createTransaction).not.toHaveBeenCalled()
})

it('買進理由留白時提醒一次，連按兩次儲存只新增一筆', async () => {
  await open({ securityId: TSMC, transactionType: 'buy' })
  await save()
  expect(alerts()).toEqual(['請輸入整數股數', '請輸入數字'])
  await type('股數', '100')
  await type('成交單價', '600')
  await save()
  expect(alerts()[0]).toContain('再按一次儲存')
  expect(api.createTransaction).not.toHaveBeenCalled()
  await act(async () => {
    const form = dialog()?.querySelector('form')
    form?.requestSubmit()
    form?.requestSubmit()
  })
  expect(api.createTransaction).toHaveBeenCalledTimes(1)
  expect(dialog()).toBeNull()
})

it('儲存失敗時保留內容並可再試', async () => {
  await open({ securityId: TSMC, transactionType: 'cash_dividend' })
  await type('除息日', '2027-01-01')
  await type('每股股利', '5')
  await save()
  expect(alerts()).toEqual(['不可晚於今天'])
  await type('除息日', '2026-12-31')
  vi.mocked(api.createTransaction).mockRejectedValueOnce(new Error('磁碟空間不足'))
  await save()
  expect(alerts()).toEqual(['磁碟空間不足'])
  await save()
  expect(dialog()).toBeNull()
})

it('修改：帶入原本的內容與理由', async () => {
  await open({ transactionId: 3 })
  expect(title()).toBe('修改交易')
  expect(input('股數').value).toBe('200')
  expect(input('買進理由').value).toBe('營收連續成長，用零股小幅加碼。')
  await type('成交單價', '610')
  await save()
  expect(dialog()).toBeNull()
  expect((await api.listTransactions(TSMC)).find((row) => row.id === 3)).toMatchObject({
    price: '610',
    amount: '122000',
    fee: '104',
  })
  const notes = await api.listNotes({ securityId: TSMC, type: 'buy_reason' })
  expect(notes.map((note) => note.transactionId)).toContain(3)
})

it('修改使之後的賣出不成立時擋下，可直接前往', async () => {
  await open({ transactionId: 1 })
  await type('股數', '100')
  expect(alerts()).toEqual([
    '這樣儲存後，2026/10/21 賣出 400 股時，庫存只有 300 股。前往這筆交易',
  ])
  expect(button('儲存').disabled).toBe(true)
  await click('前往這筆交易')
  expect(input('股數').value).toBe('400')
  expect(input('成交單價').value).toBe('660')
})

it('刪除前列出變化，取消後保留輸入中的內容', async () => {
  await open({ transactionId: 4 })
  await type('成交單價', '661')
  await click('刪除這筆交易')
  expect(title()).toBe('刪除交易')
  expect([...(dialog()?.querySelectorAll('tbody tr') ?? [])].map(textOf)).toEqual([
    '庫存800 股1,200 股',
    '均價583.00583.00',
    '已實現損益+29,7840',
  ])
  await click('取消')
  expect(input('成交單價').value).toBe('661')
  await click('刪除這筆交易')
  await click('刪除')
  expect(dialog()).toBeNull()
  expect((await api.listTransactions(TSMC)).map((row) => row.id)).not.toContain(4)
  expect(await api.listNotes({ securityId: TSMC, type: 'sell_review' })).toEqual([])
})

it('刪除會造成賣超時擋下', async () => {
  await open({ transactionId: 1 })
  await click('刪除這筆交易')
  expect(alerts()[0]).toContain('不能刪除。刪除後，2026/10/21 賣出 400 股時，庫存只有 200 股。')
  expect(() => button('刪除')).toThrow()
})

it('全部賣出後詢問是否繼續觀察', async () => {
  await open({ securityId: TSMC, transactionType: 'sell' })
  await type('股數', '800')
  await type('成交單價', '700')
  await save()
  expect(title()).toBe('台積電已全部賣出')
  expect(textOf(dialog())).toContain('目標價720下次檢視2027/1/15')
  await click('結束觀察')
  expect(dialog()).toBeNull()
  expect((await api.listWatchEntries(TSMC))[0]?.endedDate).toBe('2026-12-31')
})

it('全部賣出時沒有進行中的觀察，可加入觀察', async () => {
  const held = (await api.listTransactions(CHT)).reduce((sum, row) => sum + row.sharesDelta, 0)
  await open({ securityId: CHT, transactionType: 'sell' })
  await type('股數', String(held))
  await type('成交單價', '120')
  await save()
  await click('加入觀察')
  expect(title()).toBe('加入觀察')
})

it('選擇股票：用鍵盤搜尋與選取', async () => {
  await open()
  await save()
  expect(alerts()[0]).toBe('請選擇股票')
  await type('股票', '23')
  expect(options()).toContain('聯電 2303')
  await type('股票', '2303')
  await press('股票', 'Enter')
  expect(input('股票').value).toBe('聯電 2303')
  expect(options()).toEqual([])
  await type('股數', '1000')
  await type('成交單價', '50')
  await type('買進理由', '測試')
  await save()
  expect(await api.listTransactions(UMC)).toHaveLength(1)
})

it('交易不存在時說明原因', async () => {
  await open({ transactionId: 999 })
  expect(alerts()).toEqual(['這筆交易不存在，可能已被刪除'])
})

it('已出清的股票不能再新增股數減少的交易', async () => {
  await open({ securityId: EVERGREEN })
  await click('其他')
  await click('減資')
  await type('減資後股數', '0')
  await save()
  expect(alerts()).toEqual(['這天之前沒有庫存'])
})
