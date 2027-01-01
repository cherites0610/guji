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
      await expect(dialog.locator(':focus')).toHaveCount(1)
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
  await page.getByRole('button', { name: '新增交易' }).click()
  await expect(page.getByRole('dialog', { name: '新增交易' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('最小視窗不會超出寬度，過長的對話框可以捲動', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  await page.goto('/e2e/gallery.html')
  await page.getByRole('button', { name: '開啟對話框' }).click()
  const size = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.scrollHeight,
  ])
  expect(size).toEqual([960, 600])
  await page.getByRole('button', { name: '儲存' }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: '儲存' })).toBeInViewport({ ratio: 1 })
  await shot(page, 'minimum-size')
})
