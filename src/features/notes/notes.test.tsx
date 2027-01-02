import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '@/app'
import { api } from '@/api'
import { createMockApi } from '@/api/mock'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const [TSMC, UMC] = [1, 8]

let container: HTMLElement
let root: Root

beforeEach(() => {
  const fresh = createMockApi()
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

async function open(hash: string) {
  window.location.hash = hash
  await act(async () => root.render(<App />))
}

/** 換頁後等畫面與離開時的儲存完成 */
async function go(action: () => void) {
  await act(async () => {
    const changed = new Promise((resolve) => {
      window.addEventListener('hashchange', resolve, { once: true })
    })
    action()
    await changed
  })
  await act(async () => new Promise((resolve) => setTimeout(resolve)))
}

const textOf = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll(/\s+/g, ' ').trim()
const title = () => textOf(container.querySelector('h1'))
const main = () => container.querySelector('main')!
const aside = () => container.querySelector('aside')
const rows = () => [...main().querySelectorAll('li time')].map(textOf)
const alerts = () => [...document.querySelectorAll('[role=alert]')].map(textOf)

function button(name: string) {
  const found = [...document.querySelectorAll('button, main a')].find((item) =>
    textOf(item)?.startsWith(name),
  )
  if (!found) throw new Error(`找不到按鈕 ${name}`)
  return found as HTMLButtonElement
}
const click = (name: string) => act(async () => button(name).click())

function field(label: string) {
  const named = document.querySelector(`[aria-label="${label}"]`)
  const found = [...document.querySelectorAll('label')].find((item) => textOf(item) === label)
  const element = named ?? (found && document.getElementById(found.htmlFor))
  if (!element) throw new Error(`找不到欄位 ${label}`)
  return element as HTMLInputElement
}

async function type(label: string, value: string, isComposing = false) {
  const element = field(label)
  const prototype = Object.getPrototypeOf(element) as object
  await act(async () => {
    // 經由原型設定，React 才會視為使用者輸入
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value)
    const name = element.tagName === 'SELECT' ? 'change' : 'input'
    element.dispatchEvent(Object.assign(new Event(name, { bubbles: true }), { isComposing }))
  })
}

const optionsOf = (label: string) => [...field(label).querySelectorAll('option')].map(textOf)
const leave = () => go(() => button('所有筆記').click())

it('列出所有筆記，可依類型、標籤與股票篩選', async () => {
  await open('#/notes')
  expect(rows()).toEqual(['12/20', '12/06', '11/15', '10/21', '8/20', '7/15', '4/09', '3/12'])
  expect(textOf(main().querySelector('li'))).toContain('先不急著買聯發科，研究')
  expect([...aside()!.querySelectorAll('button')].map(textOf)).toEqual([
    '半導體 1',
    '法說會 1',
    '資產配置 1',
    '台積電4 則',
    '長榮2 則',
    '聯發科1 則',
    '不屬於個股1 則',
  ])
  await click('台積電')
  expect(rows()).toEqual(['11/15', '10/21', '8/20', '4/09'])
  await click('買進理由')
  expect(rows()).toEqual(['8/20', '4/09'])
  await click('半導體')
  expect(textOf(main())).toContain('沒有符合的筆記。')
  await click('全部')
  expect(rows()).toEqual(['11/15'])
  await click('半導體')
  await click('台積電')
  await click('不屬於個股')
  expect(rows()).toEqual(['12/06'])
})

it('搜尋標題與內文，注音選字途中不搜尋', async () => {
  await open('#/notes')
  await type('搜尋筆記', '0050')
  expect(rows()).toEqual(['12/06'])
  await type('搜尋筆記', '0050ㄍ', true)
  expect(rows()).toEqual(['12/06'])
  await type('搜尋筆記', '法說會')
  expect(rows()).toEqual(['11/15'])
})

it('沒有筆記時說明用途', async () => {
  vi.mocked(api.countNotesBySecurity).mockResolvedValue([])
  vi.mocked(api.listTags).mockResolvedValue([])
  await open('#/notes')
  expect(textOf(main())).toContain('還沒有筆記。')
  expect(aside()).toBeNull()
})

it('開啟筆記時直接顯示排版結果，沒有修改就不儲存', async () => {
  await open('#/notes/6')
  expect(title()).toBe('編輯筆記')
  expect(field('標題').value).toBe('法說會後的想法')
  const body = field('內文')
  expect([...body.querySelectorAll('h2')].map(textOf)).toEqual(['這次聽到的重點', '接下來要看'])
  expect(body.querySelectorAll('ul li, ol li')).toHaveLength(5)
  expect(textOf(body.querySelector('strong'))).toBe('市場預期也拉高了')
  expect(textOf(main())).toContain('已自動儲存')
  await leave()
  expect(api.updateNote).not.toHaveBeenCalled()
})

it('寫新筆記，離開時存完並出現在清單', async () => {
  await open('#/notes')
  await go(() => button('寫筆記').click())
  expect(title()).toBe('寫筆記')
  expect(document.activeElement).toBe(field('標題'))
  expect(() => button('刪除這則筆記')).toThrow('找不到按鈕')
  await type('標題', '第一行\n第二行')
  await type('類型', 'research')
  await type('標籤', '#法說會、 新標籤，新標籤,')
  await click('項目')
  await leave()
  expect(title()).toBe('所有筆記')
  expect(textOf(main().querySelector('li'))).toContain('第一行 第二行')
  expect(await api.getNote(9)).toMatchObject({
    title: '第一行 第二行',
    type: 'research',
    noteDate: '2026-12-31',
    tags: ['法說會', '新標籤'],
  })
})

it('相關交易依股票與類型列出，不適用時解除連結', async () => {
  await open('#/notes/2')
  expect(optionsOf('相關交易')).toEqual([
    '不連結',
    '2026/4/09 買進 1,000 股',
    '2026/8/20 買進 200 股',
  ])
  expect(field('相關交易').value).toBe('1')
  await type('類型', 'general')
  expect(optionsOf('相關交易')).toHaveLength(5)
  expect(field('相關交易').value).toBe('1')
  await type('類型', 'sell_review')
  expect(field('相關交易').value).toBe('')
  await click('改為不屬於個股')
  expect(optionsOf('相關交易')).toEqual(['沒有可連結的交易'])
  await leave()
  expect(await api.getNote(2)).toMatchObject({
    type: 'sell_review',
    securityId: null,
    transactionId: null,
  })
})

it('可以改到其他股票', async () => {
  await open('#/notes/2')
  await act(async () => field('股票').focus?.())
  const picker = container.querySelector<HTMLInputElement>('[role=combobox]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(picker, '2303')
    picker.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => container.querySelector<HTMLElement>('[role=option]')?.click())
  await leave()
  expect(await api.getNote(2)).toMatchObject({ securityId: UMC, transactionId: null })
  expect(await api.getNote(4)).toMatchObject({ securityId: TSMC })
})

it('清空日期時提示，並保留原本的日期', async () => {
  await open('#/notes/6')
  await type('日期', '')
  expect(alerts()).toEqual(['請填寫日期，目前仍是 2026/11/15'])
  await type('日期', '2026-11-16')
  expect(alerts()).toEqual([])
  await leave()
  expect((await api.getNote(6)).noteDate).toBe('2026-11-16')
})

it('離開時儲存失敗會回到筆記，可以重試', async () => {
  await open('#/notes/6')
  await type('標題', '新標題')
  vi.mocked(api.updateNote).mockRejectedValueOnce(new Error('磁碟空間不足'))
  await leave()
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  expect(title()).toBe('編輯筆記')
  expect(field('標題').value).toBe('新標題')
  expect(textOf(main())).toContain('尚未儲存')
  expect(alerts()[0]).toContain('無法儲存筆記：磁碟空間不足')
  await click('重試')
  expect(alerts()).toEqual([])
  expect((await api.getNote(6)).title).toBe('新標題')
})

it('儲存失敗時可以放棄修改', async () => {
  await open('#/notes/6')
  await type('標題', '新標題')
  vi.mocked(api.updateNote).mockRejectedValue(new Error('磁碟空間不足'))
  await leave()
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  await go(() => button('放棄修改並離開').click())
  expect(title()).toBe('所有筆記')
  expect(textOf(main())).toContain('法說會後的想法')
})

it('確認後才刪除筆記', async () => {
  await open('#/notes/6')
  await click('刪除這則筆記')
  expect(api.deleteNote).not.toHaveBeenCalled()
  await click('取消')
  await click('刪除這則筆記')
  await go(() => document.querySelector<HTMLElement>('[role=dialog] button:nth-child(2)')?.click())
  expect(title()).toBe('所有筆記')
  expect(rows()).not.toContain('11/15')
})

it('筆記不存在時說明', async () => {
  await open('#/notes/99')
  expect(title()).toBe('無法開啟筆記')
})
