import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { openGame, settle } from './support/mockApi.js'
import { SIZES, sizeName, rects } from './support/checks.js'
import { FakeGame } from './support/fakeGame.js'
import { STATES } from './support/states.js'

const DEAL = { blind: 'QH 7C', hands: ['QC JD AD 10S KS 9H', 'QS JC 10D 9D KC 8H', 'QD 7D AC 9C KH 8S', 'JS 8D AH 10C 9S 7H', 'JH KD AS 10H 8C 7S'] }
const FIXED = ['.top', '.top-phase ~ *', '.table', '.felt', '.seat', '.seat-card', '.status', '.hand', '.side']

async function freshGame(page) {
  const game = new FakeGame({ deal: DEAL, settings: { reveal_partner: true }, players: { 1: { is_bot: 1 } } })   // shown as a bot, but moved by the test
  game.alwaysPicks = 1
  return openGame(page, { game })
}
const run = async (page, ms) => {
  await settle(page)
  await page.clock.runFor(ms)
  await settle(page)
}
const poll = page => run(page, 2100)

for (const size of SIZES) {
  test(`nothing moves through a whole hand at ${sizeName(size)}`, async ({ page }) => {
    await page.setViewportSize(size)
    const api = await freshGame(page)
    await page.locator('.hand .card').first().waitFor()
    const start = await rects(page, FIXED)
    let slots = null
    const check = async what => {
      expect(await rects(page, FIXED), what).toEqual(start)
      if (api.game.state.phase !== 'playing') return
      const now = await rects(page, ['.hand > *'])
      slots ??= now
      expect(now, `hand slots, ${what}`).toEqual(slots)
    }
    // Every moment of the hand, as another player's poll would show it.
    for (let i = 0; api.game.lastHand !== 1; i++) {
      // The page plays this player's last card by itself.
      const playsItself = api.game.state.tricks.length === 5 && api.game.actor === '1'
      if (!playsItself) api.game.step()
      const { phase, tricks, currentTrick } = api.game.state
      if (phase === 'playing' && tricks.length === 0 && currentTrick.length === 0) api.game.act('crack', 2)
      if (api.game.lastHand === 1) break
      const shown = api.game.state.currentTrick.length
      await poll(page)
      await check(`step ${i}, ${api.game.state.phase}`)
      if (shown === 0 && api.game.state.phase === 'playing') await run(page, 1800)
    }
    await poll(page)
    await page.getByRole('status').filter({ hasText: /takes? it with/ }).waitFor()
    expect(await rects(page, FIXED), 'final trick').toEqual(start)
    await run(page, 1800)
    await page.locator('.table-cover').waitFor()
    expect(await rects(page, FIXED), 'result').toEqual(start)
    await page.getByRole('button', { name: /^Next hand/ }).click()
    expect(await rects(page, FIXED), 'next hand').toEqual(start)
  })
}

test('one hand can be played with the keyboard alone @phone', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const api = await freshGame(page)
  // Safari reaches buttons with Option+Tab unless a setting is changed.
  const next = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  const reach = async name => {
    await settle(page)
    for (let i = 0; i < 60; i++) {
      const label = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent)
      if (label === name || (name instanceof RegExp && name.test(label ?? ''))) return
      await page.keyboard.press(next)
    }
    throw new Error(`could not reach ${name}`)
  }
  await reach('Pick')
  await page.keyboard.press('Enter')
  for (const card of ['10 of spades', 'King of spades']) { await reach(card); await page.keyboard.press('Space') }
  await reach(/^Bury 10/)
  await page.keyboard.press('Enter')
  await reach(/^Call Ace of clubs/)
  await page.keyboard.press('Enter')
  await expect(page.getByText('Your lead')).toBeVisible()
  while (api.game.lastHand !== 1) {
    if (api.game.actor === '1') {
      const legal = page.locator('.hand button:not([aria-disabled])').first()
      if (api.game.state.tricks.length < 5) {
        await expect(legal).toBeVisible()
        await reach(await legal.getAttribute('aria-label'))
        await page.keyboard.press('Enter')
        await page.keyboard.press('Enter')
        await expect.poll(() => api.game.actor).not.toBe('1')
        await settle(page)
      } else {
        await run(page, 600)
      }
      continue
    }
    const before = api.game.state.tricks.length
    api.game.step()
    await poll(page)
    if (api.game.state.tricks.length !== before) await run(page, 1800)
  }
  await run(page, 4000)
  await page.locator('.table-cover').waitFor()
  await reach(/^Next hand/)
  await page.keyboard.press('Enter')
  await expect(page.locator('.table-cover')).toHaveCount(0)
})

const CHECKED = ['pick-with-blitz', 'pick-suggested', 'doubler', 'trick-held', 'bury', 'call-under', 'middle', 'follow-dimmed', 'result', 'schwanzer-result', 'misdeal-waiting', 'spectating', 'stand-in-for-you', 'absent-player', 'test-mode', 'connection-lost', 'stakes-explained']
for (const name of CHECKED) {
  test(`accessibility: ${name}`, async ({ page }) => {
    const { game, user, then } = STATES[name]()
    for (const size of [SIZES[2], SIZES[6]]) {
      await page.setViewportSize(size)
      if (size === SIZES[2]) {
        const api = await openGame(page, { game, ...(user && { user }) })
        await page.locator('.game').waitFor()
        if (then) await then(page, api)
        await page.clock.resume()   // the checker waits on timers of its own
      }
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      expect.soft(violations.map(v => `${v.id}: ${v.nodes.map(n => `${n.target} ${n.any[0]?.message ?? ''}`).slice(0, 3).join(' | ')}`)).toEqual([])
    }
  })
}
