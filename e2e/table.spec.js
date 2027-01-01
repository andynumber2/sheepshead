import { test, expect } from '@playwright/test'
import { openGame } from './support/mockApi.js'
import { SIZES, sizeName, expectNoOverflow, expectNoOverlap } from './support/checks.js'
import { STATES } from './support/states.js'

// Things that must never cover each other.
const PARTS = ['.top', '.plate', '.seat-score', '.seat-marks', '.seat-card .card', '.seat-extra .button', '.blind .card', '.table-prompt > *', '.table-corner .button', '.status', '.status-row .button', '.hand > *', '.seat-hand', '.misdeal-row', '.side']
// The result panel covers the table on purpose; cards slide under nothing else.
const UNDER_COVER = ['.top', '.table-cover', '.status', '.hand > *', '.side']

for (const [name, build] of Object.entries(STATES)) {
  test(`${name} fits every size @table`, async ({ page }) => {
    const { game, user, then } = build()
    await page.setViewportSize(SIZES[0])
    const api = await openGame(page, { game, ...(user && { user }) })
    await page.locator('.game').waitFor()
    if (then) await then(page, api)
    for (const size of SIZES) {
      await test.step(sizeName(size), async () => {
        await page.setViewportSize(size)
        await page.screenshot({ path: `e2e/shots/${sizeName(size)}/${name}.png` })
        await expectNoOverflow(page)
        const covered = await page.locator('.table-cover').count()
        await expectNoOverlap(page, covered ? UNDER_COVER : PARTS)
        const scrolls = await page.evaluate(() => [...document.querySelectorAll('.game, .table, .table-cover, .misdeal')].filter(el => el.scrollHeight > el.clientHeight + 1).map(el => el.className))
        expect.soft(scrolls, 'nothing on the table needs scrolling').toEqual([])
        const cut = await page.locator('.status > span').evaluateAll(els => els.filter(el => el.scrollHeight > el.clientHeight + 1).map(el => el.textContent))
        expect.soft(cut, 'the status line shows all of its text').toEqual([])
      })
    }
  })
}

// seat-bottom looks like the other seats, except where the table has no room for the extra line.
test('your score is under your name unless the table is too short', async ({ page }) => {
  const { game, user } = STATES.middle()
  await openGame(page, { game, ...(user && { user }) })
  await page.locator('.game').waitFor()
  for (const size of SIZES) {
    await page.setViewportSize(size)
    const plate = await page.locator('.seat-0 .plate').boundingBox()
    const score = await page.locator('.seat-0 .seat-score').boundingBox()
    const isUnder = score.y >= plate.y + plate.height - 1
    expect.soft(isUnder, sizeName(size)).toBe(size.height > 600)
  }
})

// Without this, a slow reply leaves the tests above checking the moment before the one they are named for.
const REACHED = { 'trick-held': /takes? it with/, 'connection-lost': /^Connection lost/ }
for (const [name, text] of Object.entries(REACHED)) {
  test(`${name} is reached even when replies are slow @table`, async ({ page }) => {
    const { game, then } = STATES[name]()
    const api = await openGame(page, { game, delay: 300 })
    await page.locator('.game').waitFor()
    await then(page, api)
    // Looks once, without waiting for the text to appear.
    expect(await page.getByRole('status').filter({ hasText: text }).isVisible()).toBe(true)
  })
}
