import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mockApi, openGame, run } from './support/mockApi.js'
import { SIZES, sizeName, expectNoOverflow } from './support/checks.js'
import { FakeGame } from './support/fakeGame.js'
import { longNames } from './support/states.js'

const DEAL = { blind: 'QH 7C', hands: ['QC JD AD 10S KS 9H', 'QS JC 10D 9D KC 8H', 'QD 7D AC 9C KH 8S', 'JS 8D AH 10C 9S 7H', 'JH KD AS 10H 8C 7S'] }
const DEFAULTS = { no_pick_variant: 'doublers', reveal_partner: false, double_on_bump: true, johnny_blitz: false, misdeal: true, brent_rule: true, is_test_mode: false }
const admin = { id: 1, username: 'Andy', is_admin: 1 }
const stranger = { id: 99, username: 'Pat', is_admin: 0 }
const listed = patch => ({ id: 12, name: "Emma's game", status: 'waiting', player_count: 2, is_member: false, my_seat_replaced: false, created_by_username: 'Emma', settings: DEFAULTS, ...patch })
const games = [
  listed({ id: 11, name: 'Friday night cards with the whole neighborhood and guests', status: 'active', player_count: 5, settings: { ...DEFAULTS, no_pick_variant: 'schwanzers', reveal_partner: true, johnny_blitz: true, misdeal: false, brent_rule: false } }),
  listed({ created_by_username: 'Bartholomew_Featherstonehaugh_Jr' }),
  listed({ id: 14, name: 'Packed', player_count: 5 }),
]
const users = [1, 2, 3].map(id => ({ id, username: ['Andy', 'Bartholomew_Featherstonehaugh_Jr', 'Tester'][id - 1], is_admin: id === 1 ? 1 : 0, is_bot: id === 3 ? 1 : 0, created_at: '2026-01-02 00:00:00', day_score: id, lifetime_score: -20 * id }))

function played(options = {}) {
  const game = new FakeGame({ deal: DEAL, multiplier: 2, ...options })
  game.alwaysPicks = 1
  return game.stepUntil(g => g.lastHand === 1)
}
function waiting(options = {}) {
  const game = new FakeGame(options)
  game.status = 'waiting'
  game.players = game.players.filter(p => ![2, 4].includes(p.seat))
  return game
}
function inTrick(n, options = {}) {
  const game = new FakeGame({ deal: DEAL, settings: { reveal_partner: true }, ...options })
  game.alwaysPicks = 1
  return game.stepUntil(g => g.state.phase === 'playing' && g.state.tricks.length === n - 1)
}
function underHand() {
  const deal = { blind: 'QH 10D', hands: ['QC JD AD 10S KS 9D', 'QS JC 9H 8H KC 7C', 'QD 7D AC 9C KH 8S', 'JS 8D AH 10C 9S 7H', 'JH KD AS 10H 8C 7S'] }
  const game = new FakeGame({ deal }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace_under', 1, { suit: 'C', underCardId: '9D' })
  return game.stepUntil(g => g.lastHand === 1)
}
const press = name => async page => { await page.getByRole('button', { name }).first().click() }
const openLastTrick = press(/^Last: /)
const inMenu = name => async page => { await press('Menu')(page); await press(name)(page) }

// Each screen: where it is, what the server says, and how to reach it.
const SCREENS = {
  'sign-in': { path: '/', api: { signedIn: false } },
  'register': { path: '/#/register', api: { signedIn: false }, then: async page => {
    await page.getByLabel('Username').fill('Andy')
    await page.getByLabel('Password', { exact: true }).fill('secret1')
    await page.getByLabel('Confirm password').fill('secret2')
    await press('Create account')(page)
  } },
  'lobby': { path: '/#/lobby', api: { user: admin, games }, then: press(/^More for Friday/) },
  'lobby-in-a-game': { path: '/#/lobby', api: { games: [listed({ id: 13, name: 'Mine', is_member: true }), ...games] } },
  'lobby-seat-taken': { path: '/#/lobby', api: { games: [listed({ id: 13, name: 'Mine', status: 'active', my_seat_replaced: true }), ...games] } },
  'lobby-empty': { path: '/#/lobby', api: {} },
  'lobby-failed': { path: '/#/lobby', api: {}, before: api => { api.gamesFail = true } },
  'new-game': { path: '/#/lobby', api: { user: admin }, then: press('New game') },
  'new-game-house-rules': { path: '/#/lobby', api: {}, then: async page => { await press('New game')(page); await page.getByText('House rules').click(); await page.getByRole('group', { name: /^Johnny/ }).getByLabel('On', { exact: true }).check() } },
  'account': { path: '/#/lobby', api: { user: admin }, then: press('Account') },
  'rules': { path: '/#/rules', api: {} },
  'waiting-room': { path: '/#/game/7', api: { game: () => waiting() } },
  'waiting-room-long-names': { path: '/#/game/7', api: { game: () => waiting({ players: longNames, name: 'Friday night cards with the whole neighborhood and guests' }) } },
  'menu': { path: '/#/game/7', api: { game: () => played({ players: { 1: { is_bot: 1, bot_type: 'play' }, 2: { can_be_replaced: true } } }) }, then: inMenu('Admin') },
  'menu-test-mode': { path: '/#/game/7', api: { user: admin, game: () => played({ settings: { is_test_mode: true } }) }, then: press('Menu') },
  'history': { path: '/#/game/7', api: { game: () => played({ players: longNames }).stepUntil(g => g.lastHand === 2) }, then: inMenu('Hand history') },
  'feedback': { path: '/#/game/7', api: { game: () => played() }, then: async page => { await inMenu('Send feedback')(page); await page.getByRole('textbox').fill('The bots play too fast to follow.') } },
  'leave-now': { path: '/#/game/7', api: { game: () => played() }, then: inMenu('Leave now') },
  'recap-over-table': { path: '/#/game/7', api: { game: () => played({ players: longNames }) }, then: async page => { await inMenu('Hand history')(page); await press(/^Hand 1:/)(page) } },
  'recap': { path: '/#/recap/7/1', api: { game: () => played() } },
  'replay-under': { path: '/#/recap/7/1/replay?seq=18', api: { game: underHand } },
  'recap-under': { path: '/#/recap/7/1', api: { game: underHand } },
  'last-trick': { path: '/#/game/7', api: { game: () => inTrick(4) }, then: openLastTrick },
  'last-trick-long-names': { path: '/#/game/7', api: { game: () => inTrick(4, { players: longNames }) }, then: openLastTrick },
  'recap-schwanzer': { path: '/#/recap/7/1', api: { game: () => { const g = new FakeGame({ deal: DEAL, settings: { no_pick_variant: 'schwanzers' } }); for (let i = 0; i < 5; i++) g.act('pass', g.actor); return g } } },
  'replay': { path: '/#/recap/7/1/replay?seq=12', api: { game: () => played() } },
  'game-over': { path: '/#/game/7', api: { game: () => { const g = played({ players: longNames }); g.status = 'complete'; return g } } },
  'paused-for-a-stranger': { path: '/#/game/7', api: { user: stranger, game: () => { const g = played(); g.status = 'waiting'; return g } } },
  'not-in-this-game': { path: '/#/game/7', api: { user: stranger, game: () => waiting() } },
  'game-not-found': { path: '/#/game/7', api: {} },
  'site-admin': { path: '/#/admin', api: { user: admin }, then: press('Edit') },
  'accounts': { path: '/#/account-management', api: { user: admin, users }, then: async page => { await page.getByRole('button', { name: 'Edit' }).first().click() } },
}

for (const [name, screen] of Object.entries(SCREENS)) {
  test(`${name} fits every size and is accessible`, async ({ page }) => {
    await page.setViewportSize(SIZES[0])
    const { game, ...rest } = screen.api
    const api = await mockApi(page, { ...rest, game: game?.() ?? null })
    screen.before?.(api)
    await page.goto(screen.path, { waitUntil: 'networkidle' })
    if (screen.then) await screen.then(page, api)
    await page.waitForLoadState('networkidle')
    for (const size of SIZES) {
      await test.step(sizeName(size), async () => {
        await page.setViewportSize(size)
        await page.screenshot({ path: `e2e/shots/${sizeName(size)}/screen-${name}.png`, fullPage: true })
        await expectNoOverflow(page)
        const small = await page.evaluate(() => [...document.querySelectorAll('button, select, input:not([type=checkbox]):not([type=radio]), a[href]')]
          .filter(el => { const r = el.getBoundingClientRect(); return r.height > 0 && r.height < 43.5 && !el.closest('.seat-hand') })
          .map(el => `${el.getAttribute('aria-label') ?? el.textContent} is ${Math.round(el.getBoundingClientRect().height)}px high`))
        expect.soft(small).toEqual([])
      })
    }
    for (const size of [SIZES[2], SIZES[6]]) {
      await page.setViewportSize(size)
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      expect.soft(violations.map(v => `${v.id}: ${v.nodes.map(n => `${n.target} ${n.any[0]?.message ?? ''}`).slice(0, 3).join(' | ')}`)).toEqual([])
    }
  })
}

test('a phone on its side is asked to turn upright; the game goes on behind', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await openGame(page, { game: played() })
  await expect(page.getByText('Turn your phone upright')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 760 })
  await expect(page.getByText('Turn your phone upright')).toBeHidden()
  await expect(page.locator('.hand')).toBeVisible()
})

test('a sheet that fills a phone has square top corners; a short one is rounded @phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await openGame(page, { game: inTrick(4) })
  // What is drawn in the very corner of the sheet: the sheet, or the shade behind a rounded corner.
  // The boxes inside the sheet are square and see-through, so they are left out.
  await page.addStyleTag({ content: '.sheet * { pointer-events: none }' })
  const corners = () => page.evaluate(() => {
    const { left, right, top } = document.querySelector('.sheet').getBoundingClientRect()
    return [left + 1, right - 1].map(x => (document.elementFromPoint(x, top + 1).closest('.sheet') ? 'sheet' : 'shade'))
  })
  await press('Menu')(page)
  expect((await page.locator('.sheet').boundingBox()).y).toBe(0)
  expect(await corners()).toEqual(['sheet', 'sheet'])
  await page.keyboard.press('Escape')
  await openLastTrick(page)
  expect(await corners()).toEqual(['shade', 'shade'])
})

test('leaving the menu open does not stop the game', async ({ page }) => {
  const api = await openGame(page, { game: played() })
  await press('Menu')(page)
  api.game.step()
  const before = api.calls.length
  await run(page, 4100)
  await expect.poll(() => api.calls.length).toBeGreaterThan(before)
})

// The app reads any "200 OK" as success, so a call that a test forgot to answer must be refused.
test('a call that no test answers is refused', async ({ request }) => {
  expect((await request.get('/api/auth/me')).status()).toBe(404)
})
