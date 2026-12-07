import { expect, openDraft, test } from './shop.js'

test('search, category and sort narrow the catalogue and recover from no results', async ({ page, shop }) => {
  await page.goto(shop.origin)
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(6)

  await page.keyboard.press('/')
  const search = page.getByRole('searchbox', { name: 'Search products' })
  await expect(search).toBeFocused()
  await search.fill('lamp')
  await expect(cards).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Arc task lamp' })).toBeVisible()

  await search.fill('nothing like this')
  await expect(page.getByRole('heading', { name: 'No products match' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(cards).toHaveCount(6)

  await page.getByRole('button', { name: /^Furniture/ }).click()
  await page.getByLabel('Sort products').selectOption('price-asc')
  await expect(cards.getByRole('heading')).toHaveText(['Steel bookends', 'Oak desk tray', 'Ash peg rail'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('a removed line can be restored, and the offer does not outlive the draft', async ({ page, shop }) => {
  await page.goto(shop.origin)
  await page.getByRole('button', { name: 'UK', exact: true }).click()
  await expect(page.getByText('Alex Morgan')).toBeVisible()
  await page.getByRole('button', { name: 'Add Oak desk tray to draft' }).click()
  await page.getByRole('button', { name: 'Add Arc task lamp to draft' }).click()
  await openDraft(page)

  await page.getByRole('button', { name: 'Remove Oak desk tray', exact: true }).click()
  await expect(page.getByLabel('Quantity of Oak desk tray')).toHaveCount(0)
  await expect(page.getByText('Removed Oak desk tray from the draft.')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Quantity of Oak desk tray')).toHaveValue('1')

  await page.getByRole('button', { name: 'Remove Oak desk tray', exact: true }).click()
  await page.getByRole('button', { name: 'Create order' }).click()
  await expect(page.getByRole('heading', { name: 'Order details', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
})

test('a category coupon leaves the draft with its last matching item', async ({ page, shop }) => {
  await page.goto(shop.origin)
  await page.getByRole('button', { name: 'UK', exact: true }).click()
  await expect(page.getByText('Alex Morgan')).toBeVisible()
  await page.getByRole('button', { name: 'Add Ash peg rail to draft' }).click()
  await page.getByRole('button', { name: 'Add Linen desk mat to draft' }).click()
  await openDraft(page)

  const coupon = page.getByRole('button', { name: /DESK15/ })
  await coupon.click()
  await expect(coupon).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('GBP £65.34')).toBeVisible()

  await page.getByRole('button', { name: 'Remove Ash peg rail', exact: true }).click()
  await expect(page.getByText('DESK15 removed. The draft has no furniture items.')).toBeVisible()
  await expect(coupon).toHaveAttribute('aria-pressed', 'false')
  await expect(coupon).toBeDisabled()
  await expect(page.getByText('GBP £22.50')).toBeVisible()
})

test('the chosen theme survives a reload', async ({ page, shop }) => {
  await page.goto(shop.origin)
  const html = page.locator('html')
  const initial = await html.getAttribute('data-theme')
  const other = initial === 'dark' ? 'light' : 'dark'
  await page.getByRole('button', { name: 'Switch to ' + other + ' theme' }).click()
  await expect(html).toHaveAttribute('data-theme', other)
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', other)
})

test('the keyboard shortcut on a focused button creates exactly one order', async ({ page, shop }) => {
  await page.goto(shop.origin)
  await page.getByRole('button', { name: 'UK', exact: true }).click()
  await expect(page.getByText('Alex Morgan')).toBeVisible()
  await page.getByRole('button', { name: 'Add Arc task lamp to draft' }).click()
  await openDraft(page)
  const submit = page.getByRole('button', { name: 'Create order' })
  await expect(submit).toBeEnabled()
  // Enter on the button and the page-wide shortcut both fire. Only one may place an order.
  await submit.focus()
  await page.keyboard.press('Control+Enter')
  await expect(page).toHaveURL(/#orders\/[\da-f-]+$/)
  await expect(page.getByText('GBP £82.80')).toBeVisible()
  expect((await shop.pool.query('SELECT count(*)::int AS count FROM orders')).rows[0].count).toBe(1)
})

test('the draft sheet closes with Escape and gives the page back', async ({ page, shop }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'Only small screens show the draft as a sheet.')
  await page.goto(shop.origin)
  await page.getByRole('button', { name: 'Add Linen desk mat to draft' }).click()
  await openDraft(page)
  await expect(page.getByRole('dialog', { name: 'Order draft' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Order draft' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'View draft' })).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Order history' }).click()
  await expect(page.getByRole('heading', { name: 'Find customer orders' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
