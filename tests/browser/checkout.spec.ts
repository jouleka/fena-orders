import { closeDraft, expect, openDraft, test } from './shop.js'

test('Irish customer reviews a discounted order, retries a declined payment and refunds from history', async ({
  page,
  shop
}) => {
  await page.goto(shop.origin)
  await page.getByLabel('Customer email').fill('aoife@example.test')
  await page.getByRole('button', { name: 'Look up customer' }).click()
  await expect(page.getByText('Aoife Kelly')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Ash peg rail to draft' })).toBeDisabled()
  await page.getByRole('button', { name: 'Add Pocket speaker to draft' }).click()
  await openDraft(page)
  await page.getByRole('button', { name: 'Increase Pocket speaker quantity' }).click()
  await page.getByRole('group', { name: 'Discount coupon' }).getByRole('button', { name: /TECH12/ }).click()
  await expect(page.getByText('€112.57', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Create order' }).click()
  await expect(page).toHaveURL(/#orders\/[\da-f-]+$/)
  const detailUrl = page.url()
  await expect(page.getByText('Pending', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Simulate failed payment' }).click()
  await expect(page.getByText('Failed', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Simulate successful payment' }).click()
  await expect(page.getByText('Paid', { exact: true })).toBeVisible()
  // The stamp lands with a flourish. It must not make a phone screen scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByRole('navigation').getByRole('link', { name: 'Order history' }).click()
  // The list shows the order status and the payment status separately.
  const row = page.locator(`a[href="${new URL(detailUrl).hash}"]`)
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible()
  await expect(row.getByText('Paid', { exact: true })).toBeVisible()
  await row.click()
  await page.reload()
  await page.getByRole('button', { name: 'Request full refund' }).click()
  await page.getByRole('button', { name: 'Confirm full refund' }).click()
  await expect(page.getByText('The full payment of €112.57 has been refunded.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('recovers the original last-stock order after a lost response and a page reload', async ({
  page,
  shop
}) => {
  await page.goto(shop.origin)
  await page.getByRole('button', { name: 'UK', exact: true }).click()
  await expect(page.getByText('Alex Morgan')).toBeVisible()
  await page.getByRole('button', { name: 'Add Ash peg rail to draft' }).click()
  await openDraft(page)
  await page.getByLabel('Quantity of Ash peg rail').fill('3')
  await page.getByLabel('Quantity of Ash peg rail').press('Tab')
  await expect(page.getByText('£151.20', { exact: false })).toBeVisible()

  let originalId: string | undefined
  await page.route(
    '**/api/orders',
    async (route) => {
      const committed = await route.fetch()
      expect(committed.status()).toBe(201)
      originalId = (await committed.json()).id
      await route.abort('failed')
    },
    { times: 1 }
  )
  await page.getByRole('button', { name: 'Create order' }).click()
  await expect(page.getByRole('button', { name: 'Recover order' })).toBeEnabled()
  // Looking at someone else's history must not change which order the retry will recover.
  await closeDraft(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Order history' }).click()
  await page.getByRole('button', { name: 'Change customer' }).click()
  await page.getByRole('button', { name: 'Ireland', exact: true }).click()
  await expect(page.getByText('Aoife Kelly')).toBeVisible()
  await page.getByRole('link', { name: 'Catalogue', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Add Ash peg rail to draft' })).toBeDisabled()
  await openDraft(page)
  await page.getByRole('button', { name: 'Recover order' }).click()
  await expect(page.getByRole('heading', { name: 'Order details', exact: true })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#orders/' + originalId)
  const rows = await shop.pool.query('SELECT id FROM orders WHERE customer_id = $1', ['alex'])
  expect(rows.rows).toEqual([{ id: originalId }])
})

test('reloading another customer’s history preserves the selected customer and the original draft', async ({
  page,
  shop
}) => {
  await page.goto(shop.origin)
  await page.getByRole('button', { name: 'UK', exact: true }).click()
  await expect(page.getByText('Alex Morgan')).toBeVisible()
  await page.getByRole('button', { name: 'Add Arc task lamp to draft' }).click()
  await page.getByRole('navigation').getByRole('link', { name: 'Order history' }).click()
  await page.getByRole('button', { name: 'Change customer' }).click()
  await page.getByRole('button', { name: 'Ireland', exact: true }).click()
  await expect(page.getByText('Aoife Kelly')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Aoife Kelly')).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Catalogue' }).click()
  await expect(page.getByText('Alex Morgan')).toBeVisible()
  await openDraft(page)
  await expect(page.getByLabel('Quantity of Arc task lamp')).toHaveValue('1')
})

test('a customer can pay a fresh order with an incorrect device clock', async ({ page, shop }) => {
  await page.clock.setFixedTime(new Date(Date.now() + 86_400_000))
  await page.goto(shop.origin)
  await page.getByRole('button', { name: 'UK', exact: true }).click()
  await expect(page.getByText('Alex Morgan')).toBeVisible()
  await page.getByRole('button', { name: 'Add Arc task lamp to draft' }).click()
  await openDraft(page)
  await page.getByRole('button', { name: 'Create order' }).click()
  await expect(page.getByText(/Payment window · (10:00|9:[0-5][0-9])/)).toBeVisible()
  await page.getByRole('button', { name: 'Simulate successful payment' }).click()
  await expect(page.getByText('Paid', { exact: true })).toBeVisible()
})
