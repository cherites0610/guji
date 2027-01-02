import { expect, type Page, test } from '@playwright/test'

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` })

for (const colorScheme of ['light', 'dark'] as const) {
  test(`觀察對話框 ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/#/stocks/6')
    await page.getByRole('button', { name: '重新加入觀察' }).click()
    await expect(page.getByText('2026/12/31 收盤價')).toBeVisible()
    await shot(page, `watch-add-${colorScheme}`)
    await page.getByRole('button', { name: '取消' }).click()

    await page.goto('/#/stocks/4')
    await page.getByRole('button', { name: '編輯觀察' }).first().click()
    await expect(page.getByLabel('目標價')).toHaveValue('1150')
    await shot(page, `watch-edit-${colorScheme}`)
    await page.getByRole('button', { name: '結束觀察' }).click()
    await expect(page.getByLabel('結束日')).toBeVisible()
    await shot(page, `watch-end-${colorScheme}`)
  })
}

test('結束後重新加入，個股頁跟著更新', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  await page.goto('/#/stocks/4')
  await page.getByRole('button', { name: '編輯觀察' }).first().click()
  await shot(page, 'watch-minimum')
  await page.getByRole('button', { name: '結束觀察' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '結束觀察' }).click()
  // 時間軸的舊紀錄也有同名按鈕
  await page.getByRole('complementary').getByRole('button', { name: '加入觀察' }).click()
  await page.getByLabel('目標價').fill('1,100')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByRole('heading', { name: '距離目標價' })).toBeVisible()
  await expect(page.getByText(/就到 1,100/)).toBeVisible()
})
