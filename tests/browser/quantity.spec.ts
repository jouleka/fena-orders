import { expect, openDraft, test } from './shop.js'

test.beforeEach(async ({ page, shop }) => {
  await page.goto(shop.origin)
  await page.getByRole('button', { name: 'UK', exact: true }).click()
  await expect(page.getByText('Alex Morgan')).toBeVisible()
})

test('invalid or empty quantities remain visible and cannot create the previous basket', async ({ page, shop }) => {
  await page.getByRole('button', { name: 'Add Ash peg rail to draft' }).click()
  await openDraft(page)
  const field = page.getByRole('spinbutton', { name: 'Quantity of Ash peg rail' })
  const submit = page.getByRole('button', { name: 'Create order' })
  await expect(submit).toBeEnabled()

  for (const value of ['4', '', '1.5']) {
    await field.fill(value)
    await field.press('Tab')
    await expect(field).toHaveValue(value)
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription('Enter a whole quantity from 1 to 3.')
    await expect(submit).toBeDisabled()
  }
  expect((await shop.pool.query('SELECT count(*)::int AS count FROM orders')).rows[0].count).toBe(0)

  await field.fill('2')
  await expect(field).toBeFocused()
  await submit.click()
  await expect(page.getByText('2 × £42.00')).toBeVisible()
  await expect(page.getByText('GBP £100.80')).toBeVisible()
})

test('typing a multi-digit quantity keeps keyboard focus and checks out the quoted amount', async ({ page }) => {
  await page.getByRole('button', { name: 'Add Pocket speaker to draft' }).click()
  await openDraft(page)
  const field = page.getByRole('spinbutton', { name: 'Quantity of Pocket speaker' })
  await field.fill('')
  await field.pressSequentially('12')
  await expect(field).toHaveValue('12')
  await expect(field).toBeFocused()
  await expect(page.getByText('GBP £633.60')).toBeVisible()
  await field.press('Tab')
  await expect(page.getByRole('button', { name: 'Increase Pocket speaker quantity' })).toBeFocused()
  const submit = page.getByRole('button', { name: 'Create order' })
  await submit.focus()
  await submit.press('Enter')
  await expect(page.getByText('12 × £44.00')).toBeVisible()
  await expect(page.getByText('GBP £633.60')).toBeVisible()
})
