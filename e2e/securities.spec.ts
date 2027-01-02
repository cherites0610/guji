import { expect, type Page, test } from '@playwright/test'

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` })

for (const colorScheme of ['light', 'dark'] as const) {
  test(`手動新增與修改股票 ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/')
    await page.getByPlaceholder('搜尋').fill('範例科技')
    await page.getByRole('button', { name: '手動新增股票' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('代號').fill('9999')
    await dialog.getByLabel('名稱').fill('範例科技')
    await shot(page, `security-add-${colorScheme}`)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: '已新增範例科技' })).toBeVisible()
    await shot(page, `security-added-${colorScheme}`)
    await dialog.getByRole('button', { name: '先不用' }).click()

    await page.goto('/#/stocks/1')
    await page.getByRole('button', { name: '修改股票' }).click()
    await expect(dialog.getByLabel('名稱')).toHaveValue('台積電')
    await shot(page, `security-edit-${colorScheme}`)
  })
}

test('新增後加入觀察，出現在左側清單', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  await page.goto('/')
  await page.getByPlaceholder('搜尋').fill('9999')
  await page.getByRole('button', { name: '手動新增股票' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('代號').fill('9999')
  await dialog.getByLabel('名稱').fill('範例科技')
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: '加入觀察' }).click()
  await expect(dialog.getByText('範例科技 9999')).toBeVisible()
  await dialog.getByRole('button', { name: '加入', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('navigation').getByText('範例科技')).toBeVisible()
})
