import { expect, type Page, test } from '@playwright/test'

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` })
const dialogOf = (page: Page) => page.getByRole('dialog')

async function openForm(page: Page) {
  await page.goto('/#/stocks/1')
  await page.getByRole('button', { name: '新增交易' }).click()
  await expect(dialogOf(page)).toBeVisible()
}

/** 對話框內超出寬度的元素 */
const overflowing = (page: Page) =>
  dialogOf(page).evaluate((dialog) =>
    [...dialog.querySelectorAll('*')]
      .filter((element) => !element.matches('.sr-only, input, [hidden] *'))
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .filter((element) => getComputedStyle(element).display !== 'inline')
      .map((element) => element.outerHTML.slice(0, 120)),
  )

for (const colorScheme of ['light', 'dark'] as const) {
  test(`交易表單 ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await openForm(page)
    await shot(page, `transaction-buy-${colorScheme}`)
    await page.getByRole('radio', { name: '賣出' }).click()
    await page.getByLabel('股數，庫存 800').fill('300')
    await page.getByLabel('成交單價').fill('648')
    await expect(page.getByText('193,651')).toBeVisible()
    await shot(page, `transaction-sell-${colorScheme}`)
  })
}

test('最小視窗的每種交易類型都不會超出寬度', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  await openForm(page)
  for (const name of ['買進', '賣出', '現金股利']) {
    await page.getByRole('radio', { name }).click()
    expect(await overflowing(page)).toEqual([])
    await shot(page, `transaction-minimum-${name}`)
  }
  for (const name of ['期初庫存', '股票股利', '分割', '減資']) {
    await page.getByRole('radio', { name: '其他' }).click()
    await expect(page.getByRole('button', { name })).toBeVisible()
    if (name === '期初庫存') await shot(page, 'transaction-others')
    await page.getByRole('button', { name }).click()
    await expect(page.getByRole('heading', { name })).toBeVisible()
    expect(await overflowing(page)).toEqual([])
    await shot(page, `transaction-minimum-${name}`)
  }
})

test('選擇股票：Esc 只收起清單，用方向鍵與 Enter 選取', async ({ page }) => {
  await openForm(page)
  const picker = page.getByRole('combobox', { name: '股票' })
  await picker.click()
  await expect(page.getByRole('option').first()).toBeInViewport({ ratio: 1 })
  await picker.fill('23')
  await expect(page.getByRole('option', { name: '聯電' })).toBeVisible()
  await shot(page, 'transaction-picker')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(dialogOf(page)).toBeVisible()
  await expect(picker).toHaveValue('台積電 2330')
  await picker.fill('2303')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(picker).toHaveValue('聯電 2303')
  await picker.fill('0050')
  await page.getByRole('option', { name: '元大台灣50' }).click()
  await expect(picker).toHaveValue('元大台灣50 0050')
  await page.keyboard.press('Escape')
  await expect(dialogOf(page)).toBeHidden()
})

test('刪除前的變化，以及前往造成衝突的交易後焦點回到原處', async ({ page }) => {
  await page.goto('/#/stocks/1')
  await page.getByRole('button', { name: '賣出', exact: true }).click()
  await page.getByRole('button', { name: '刪除這筆交易' }).click()
  await expect(page.getByRole('button', { name: '取消' })).toBeFocused()
  await shot(page, 'transaction-remove')
  await page.keyboard.press('Escape')

  const opener = page.getByRole('button', { name: '買進', exact: true }).last()
  await opener.click()
  await page.getByLabel('股數').fill('100')
  await expect(page.getByRole('button', { name: '儲存' })).toBeDisabled()
  await shot(page, 'transaction-conflict')
  await page.getByRole('button', { name: '前往這筆交易' }).click()
  await expect(page.getByLabel('成交單價')).toHaveValue('660')
  expect(
    await dialogOf(page).evaluate((element) => element.contains(document.activeElement)),
  ).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialogOf(page)).toBeHidden()
  await expect(opener).toBeFocused()
})

test('全部賣出後詢問是否繼續觀察', async ({ page }) => {
  await openForm(page)
  await page.getByRole('radio', { name: '賣出' }).click()
  await page.getByLabel('股數，庫存 800').fill('800')
  await page.getByLabel('成交單價').fill('700')
  await page.getByRole('button', { name: '儲存' }).click()
  await expect(page.getByRole('dialog', { name: '台積電已全部賣出' })).toBeVisible()
  await expect(page.getByRole('button', { name: '繼續觀察' })).toBeFocused()
  await shot(page, 'transaction-sold-out')
})
