import { expect, type Page, test } from '@playwright/test'

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` })

for (const colorScheme of ['light', 'dark'] as const) {
  test(`元件外觀 ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/e2e/gallery.html')
    await expect(page.getByRole('heading', { name: '股票名稱' })).toBeVisible()
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      colorScheme === 'light' ? 'rgb(240, 240, 238)' : 'rgb(19, 19, 18)',
    )
    await shot(page, `gallery-${colorScheme}`)
    await page.getByRole('button', { name: '開啟對話框' }).click()
    await expect(page.getByLabel('股數，庫存 800')).toHaveAccessibleDescription('超過庫存 800 股')
    await shot(page, `gallery-dialog-${colorScheme}`)
  })

  test(`每個畫面 ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    for (const [name, hash, title] of [
      ['overview', '', '總覽'],
      ['stock', '#/stocks/1', '台積電 2330'],
      ['stock-watching', '#/stocks/4', '聯發科 2454'],
      ['stock-closed', '#/stocks/6', '長榮 2603'],
      ['notes', '#/notes', '所有筆記'],
      ['note-new', '#/notes/new', '寫筆記'],
      ['settings', '#/settings', '設定'],
    ] as const) {
      await page.goto(`/${hash}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
      await shot(page, `${name}-${colorScheme}`)
    }
    await page.goto('/?data=empty')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('從第一檔股票開始')
    await shot(page, `first-run-${colorScheme}`)
  })
}

test('對話框的焦點不會跑到後方，按 Esc 關閉後回到原本的按鈕', async ({ page }) => {
  await page.goto('/e2e/gallery.html')
  const opener = page.getByRole('button', { name: '開啟對話框' })
  await opener.click()
  const dialog = page.getByRole('dialog', { name: '新增交易' })
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let count = 0; count < 15; count += 1) {
      await page.keyboard.press(key)
      // 日期欄的月曆圖示在瀏覽器內部，`:focus` 對不到，改看 activeElement
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
    }
  }
  // 點擊外側不關閉，避免輸入到一半的內容不見
  await page.mouse.click(5, 5)
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
})

test('從總覽開啟與關閉新增交易', async ({ page }) => {
  await page.goto('/')
  const opener = page.getByRole('button', { name: '新增交易' })
  await opener.click()
  await expect(page.getByRole('dialog', { name: '新增交易' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(opener).toBeFocused()
})

/** 內容超出寬度的元素 */
const overflowing = (page: Page) =>
  page.evaluate(() =>
    // sr-only 與 truncate 的文字本來就會裁切
    [...document.querySelectorAll('main, main *, aside, aside *')]
      .filter((element) => !element.matches('.sr-only, .truncate'))
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .filter((element) => getComputedStyle(element).display !== 'inline')
      .map((element) => element.outerHTML.slice(0, 120)),
  )

test('最小視窗的總覽不會超出寬度，搜尋結果不被裁切', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  await page.goto('/')
  await expect(page.getByRole('row', { name: '中華電' })).toBeVisible()
  expect(await overflowing(page)).toEqual([])
  await shot(page, 'overview-minimum')
  await page.getByRole('searchbox').fill('23')
  await expect(page.getByRole('button', { name: '買進廣達' })).toBeInViewport({ ratio: 1 })
  await shot(page, 'search')
  await page.getByRole('button', { name: /台達電/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('台達電 2308')
})

test('最小視窗的個股頁不會超出寬度', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  await page.goto('/#/stocks/1')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('台積電 2330')
  expect(await overflowing(page)).toEqual([])
  await shot(page, 'stock-minimum')
  await page.getByRole('button', { name: '修改收盤價' }).click()
  await expect(page.getByRole('dialog', { name: '台積電的收盤價' })).toBeVisible()
  await shot(page, 'stock-price')
})

test('最小視窗不會超出寬度，過長的對話框可以捲動', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  await page.goto('/e2e/gallery.html')
  await expect(page.getByRole('heading', { name: '股票名稱' })).toBeVisible()
  const tooWide = await page.evaluate(() =>
    [...document.querySelectorAll('html, main > div, nav, aside')]
      .filter((element) => element.scrollWidth > element.clientWidth)
      .map((element) => element.tagName),
  )
  expect(tooWide).toEqual([])

  await page.getByRole('button', { name: '開啟對話框' }).click()
  await page.getByLabel('賣出檢討').evaluate((element) => {
    element.style.height = '400px'
  })
  const save = page.getByRole('button', { name: '儲存' })
  await expect(save).not.toBeInViewport()
  await page.getByLabel('賣出檢討').hover()
  await page.mouse.wheel(0, 1000)
  await expect(save).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: '關閉' })).toBeInViewport({ ratio: 1 })
  await shot(page, 'minimum-size')
})
