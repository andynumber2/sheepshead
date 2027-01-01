// The whole path a new player takes, against the real server and database.
import { test, expect } from '@playwright/test'

const DEVICES = { 'on a phone @phone': { width: 390, height: 760 }, 'on a desktop': { width: 1280, height: 800 } }

for (const [where, viewport] of Object.entries(DEVICES)) {
  test(`register, create, fill with bots, play a hand, see the result, leave: ${where}`, async ({ page, browserName }) => {
    test.setTimeout(240_000)
    const failures = []
    page.on('pageerror', e => failures.push(e.message))
    page.on('response', r => { if (r.status() >= 500) failures.push(`${r.status()} ${r.url()}`) })
    const log = []
    page.on('response', async r => { if (r.url().includes('/action')) log.push(r.request().postData() + ' -> ' + r.status() + ' ' + await r.text().catch(() => '')) })
    await page.setViewportSize(viewport)
    const button = name => page.getByRole('button', { name })

    await page.goto('/')
    await page.getByRole('link', { name: 'Create one' }).click()
    await expect(page.getByText('Create an account')).toBeVisible()
    await page.getByLabel('Username').fill(`p_${browserName}_${viewport.width}_${crypto.randomUUID().slice(0, 8)}`)
    await page.getByLabel('Password', { exact: true }).fill('secret1')
    await page.getByLabel('Confirm password').fill('secret1')
    await button('Create account').click()

    await button('New game').click()
    await button('Create').click()
    await expect(page.getByText('Waiting for players… (1/5)')).toBeVisible()
    await button('Fill with bots').click()
    await expect(page.locator('.game')).toBeVisible()

    // Act whenever it is this player's turn, until the hand's result shows.
    const pick = page.getByRole('button', { name: 'Pick', exact: true })
    const nextHand = button(/^Next hand/)
    const visible = async locator => (await locator.count()) > 0 && locator.first().isVisible()
    for (let i = 0; i < 600 && !(await visible(nextHand)); i++) {
      if (await visible(pick)) {
        await pick.click()
        await expect(pick).toHaveCount(0)
      }
      else if (await visible(button('Bury'))) {
        const cards = page.locator('.hand button:not([aria-disabled])')
        await cards.nth(6).click()
        await cards.nth(7).click()
        await button(/^Bury .* and /).click()
        await expect(button(/^Bury/)).toHaveCount(0)
      } else if (await visible(page.locator('.call-tile'))) {
        await page.locator('.call-tile').first().click()
        if (await visible(button('Confirm'))) {
          await page.locator('.hand button').first().click()
          await button('Confirm').click()
        }
        await expect(page.locator('.call-tile')).toHaveCount(0)
      } else {
        const legal = page.locator('.hand button:not([aria-disabled])')
        const playing = await visible(page.getByText(/^Trick \d of 6$/))
        if (playing && await visible(legal)) {
          // The last card plays itself, so it may be gone before the tap lands.
          await legal.first().click({ timeout: 2000 }).catch(() => {})
          await page.locator('.hand .is-lifted').click({ timeout: 2000 }).catch(() => {})
        }
      }
      await page.waitForTimeout(100)
    }
    if (!(await visible(nextHand))) for (const line of log.slice(-12)) console.log(line)
    await expect(nextHand).toBeVisible()
    await expect(page.locator('.result h2')).toHaveText(/won|loses? the Schwanzer/)

    await button('See the whole hand').click()
    await expect(page.getByRole('dialog', { name: /^Hand \d+ Recap$/ })).toBeVisible()
    await button('Back to the table').click()
    await nextHand.click()

    await button('Menu').click()
    await button('Leave now').click()
    await expect(page.getByRole('alertdialog')).toContainText("You're the last player")
    await page.getByRole('alertdialog').getByRole('button', { name: 'Leave now' }).click()
    await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    expect(failures).toEqual([])
  })
}
