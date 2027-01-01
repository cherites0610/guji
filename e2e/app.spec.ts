import { expect, test } from '@playwright/test'

test('開啟畫面時沒有錯誤', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.goto('/')
  await expect(page.locator('main')).toBeAttached()
  expect(errors).toEqual([])
})
