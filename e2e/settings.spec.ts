import { expect, type Page, test } from '@playwright/test'

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` })

for (const colorScheme of ['light', 'dark'] as const) {
  test(`設定 ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/#/settings')
    const discount = page.getByLabel('手續費折扣')
    await discount.fill('65')
    await discount.press('Enter')
    await expect(page.getByText('請填 0 到 10，例如 65 折填 6.5')).toBeVisible()
    await shot(page, `settings-error-${colorScheme}`)
    await discount.fill('6.5')
    await discount.press('Enter')
    await expect(page.getByText('已儲存')).toBeVisible()
    await page.getByRole('button', { name: '立即備份' }).click()
    await expect(page.getByText('已備份到')).toBeVisible()
    await page.getByText('已備份到').scrollIntoViewIfNeeded()
    await shot(page, `settings-backup-${colorScheme}`)
    await page.getByRole('button', { name: '選擇檔案' }).click()
    const dialog = page.getByRole('dialog', { name: '從備份還原' })
    await expect(dialog).toBeVisible()
    await shot(page, `settings-restore-${colorScheme}`)
    await dialog.getByRole('button', { name: '還原' }).click()
    await expect(dialog).toBeHidden()
    await expect(discount).toHaveValue('6')
  })
}

test('最小視窗的設定與第一次使用，不會左右捲動', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  const fits = () =>
    page.getByRole('main').evaluate((element) => element.scrollWidth <= element.clientWidth)
  await page.goto('/#/settings')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('設定')
  expect(await fits()).toBe(true)
  await shot(page, 'settings-min')
  await page.goto('/?data=empty')
  await expect(page.getByText('手續費目前以沒有折扣試算。')).toBeVisible()
  expect(await fits()).toBe(true)
  await shot(page, 'first-run-min')
})

test('第一次使用：從設定折扣到記下第一筆', async ({ page }) => {
  await page.goto('/?data=empty')
  await page.getByRole('link', { name: '設定你的折扣' }).click()
  await page.getByLabel('手續費折扣').fill('6')
  await page.getByRole('link', { name: '總覽' }).click()
  await expect(page.getByText('手續費目前以 6 折試算。')).toBeVisible()
  await page.getByRole('button', { name: '觀察一檔股票' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('股票').fill('2330')
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: '加入', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('總覽')
})
