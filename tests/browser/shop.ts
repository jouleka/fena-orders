import { test as base, type Page } from '@playwright/test'
import { startFixture } from '../fixture.js'

type Shop = Awaited<ReturnType<typeof startFixture>>

export const test = base.extend<{ shop: Shop }, { server: Shop }>({
  server: [
    async ({}, use) => {
      const server = await startFixture()
      try {
        await use(server)
      } finally {
        await server.close()
      }
    },
    { scope: 'worker' }
  ],
  shop: async ({ server }, use) => {
    await server.reset()
    await use(server)
  }
})

/** Small screens keep the order draft in a sheet. Wide screens always show it beside the catalogue. */
const hasDraftSheet = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1080

export async function openDraft(page: Page) {
  if (hasDraftSheet(page)) await page.getByRole('button', { name: 'View draft' }).click()
}

export async function closeDraft(page: Page) {
  if (hasDraftSheet(page)) await page.getByRole('button', { name: 'Close draft' }).click()
}

export { expect } from '@playwright/test'
