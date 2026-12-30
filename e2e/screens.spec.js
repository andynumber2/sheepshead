import { test, expect } from '@playwright/test'
import { mockApi } from './support/mockApi.js'

test('signs in and reaches the lobby', async ({ page }) => {
  await mockApi(page, { signedIn: false })
  await page.goto('/')
  await page.getByLabel('Username').fill('Andy')
  await page.getByLabel('Password').fill('secret1')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible()
})
