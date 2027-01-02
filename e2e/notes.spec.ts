import { expect, type Page, test } from '@playwright/test'

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` })
const bodyOf = (page: Page) => page.getByRole('textbox', { name: '內文' })
/** 內文的 HTML，不含編輯器為了方便輸入而留的最後一個空白段落 */
const htmlOf = async (page: Page) =>
  (await bodyOf(page).innerHTML()).replace(/<p><br class="ProseMirror-trailingBreak"><\/p>$/, '')
const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: '排版' }).getByRole('button', { name })

/** 內容超出寬度的元素 */
const overflowing = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main, main *, aside, aside *')]
      .filter((element) => !element.matches('.sr-only, .truncate, input'))
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .filter((element) => getComputedStyle(element).display !== 'inline')
      .map((element) => element.outerHTML.slice(0, 120)),
  )

/** 離開筆記再從清單開啟 */
async function reopen(page: Page, title: string) {
  await page.getByRole('main').getByRole('link', { name: '所有筆記' }).click()
  await page.getByRole('button', { name: title }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('編輯筆記')
}

async function startNote(page: Page, title: string) {
  await page.goto('/#/notes/new')
  await expect(page.getByRole('textbox', { name: '標題' })).toBeFocused()
  await page.keyboard.type(title)
  await page.keyboard.press('Enter')
  await expect(bodyOf(page)).toBeFocused()
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`編輯筆記 ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/#/notes/6')
    await bodyOf(page).getByText('市場預期也拉高了').click()
    await expect(tool(page, '粗體')).toHaveAttribute('aria-pressed', 'true')
    await shot(page, `note-edit-${colorScheme}`)
  })
}

test('最小視窗不會超出寬度', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 })
  for (const [name, hash, title] of [
    ['notes', '#/notes', '所有筆記'],
    ['note-edit', '#/notes/6', '編輯筆記'],
  ] as const) {
    await page.goto(`/${hash}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    expect(await overflowing(page)).toEqual([])
    await shot(page, `${name}-minimum`)
  }
  await page.getByRole('combobox', { name: '股票' }).click()
  const stocks = page.getByRole('listbox', { name: '股票' })
  await expect(stocks.getByRole('option').first()).toBeInViewport({ ratio: 1 })
  await shot(page, 'note-stock-picker')
})

test('五種格式可以套用與取消，重新開啟後不變', async ({ page }) => {
  await startNote(page, '格式')
  const type = (text: string) => page.keyboard.type(text)
  const enter = () => page.keyboard.press('Enter')

  await tool(page, '小標題').click()
  await expect(tool(page, '小標題')).toHaveAttribute('aria-pressed', 'true')
  await type('重點')
  await enter()
  await expect(tool(page, '小標題')).toHaveAttribute('aria-pressed', 'false')
  await type('但')
  await tool(page, '粗體').click()
  await type('預期拉高了。')
  await tool(page, '粗體').click()
  await type('先不動')
  await enter()
  for (const [name, text] of [
    ['項目', '甲'],
    ['編號', '乙'],
    ['引用', '丙'],
  ] as const) {
    await tool(page, name).click()
    await expect(tool(page, name)).toHaveAttribute('aria-pressed', 'true')
    await type(text)
    await enter()
    // 再按一次取消
    await tool(page, name).click()
    await expect(tool(page, name)).toHaveAttribute('aria-pressed', 'false')
  }
  await type('- 結尾')
  await shot(page, 'note-formats')

  const html = await htmlOf(page)
  expect(html).toBe(
    '<h2>重點</h2><p>但<strong>預期拉高了。</strong>先不動</p><ul><li><p>甲</p></li></ul>' +
      '<ol><li><p>乙</p></li></ol><blockquote><p>丙</p></blockquote><p>- 結尾</p>',
  )
  await reopen(page, '格式')
  expect(await htmlOf(page)).toBe(html)
})

test('貼上網頁內容時只保留支援的格式', async ({ page }) => {
  await startNote(page, '貼上')
  await bodyOf(page).evaluate((element) => {
    const data = new DataTransfer()
    data.setData(
      'text/html',
      '<h3>標題</h3><p><a href="https://example.com">連結</a>與<em>斜體</em><b>粗體</b></p>' +
        '<ul><li>項目</li></ul>',
    )
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  await expect(bodyOf(page).locator('h2')).toHaveText('標題')
  await expect(bodyOf(page).locator('strong')).toHaveText('粗體')
  await expect(bodyOf(page).locator('ul li')).toHaveText('項目')
  await expect(bodyOf(page).locator('a, em')).toHaveCount(0)
})

test('中文輸入法選字途中自動儲存，文字不重複也不遺失', async ({ page }) => {
  await startNote(page, '輸入法')
  const input = await page.context().newCDPSession(page)
  const compose = (text: string) =>
    input.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    })
  await tool(page, '項目').click()
  for (const [draft, text] of [
    ['ㄊㄞˊ', '台'],
    ['ㄐㄧ ㄉㄧㄢˋ', '積電'],
  ] as const) {
    await compose(draft)
    // 超過自動儲存的等待時間
    await page.waitForTimeout(1000)
    await compose(text)
    await input.send('Input.insertText', { text })
  }
  await expect(bodyOf(page).locator('li')).toHaveText('台積電')
  await expect(page.getByText('已自動儲存')).toBeVisible()
  await reopen(page, '輸入法')
  await expect(bodyOf(page).locator('li')).toHaveText('台積電')
})
