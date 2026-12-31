import { expect } from '@playwright/test'

// Answers every /api call in the browser from a FakeGame, so no server state is involved.
export async function mockApi(page, { user = { id: 1, username: 'Andy', is_admin: 0 }, game = null, games = [], users = [], signedIn = true } = {}) {
  const api = { user, game, games, users, signedIn, offline: false, calls: [], gamesFail: false }

  await page.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api', '')
    const method = request.method()
    const body = request.postDataJSON()
    api.calls.push({ method, path, body })
    if (api.offline) return route.abort('internetdisconnected')
    const reply = (json, status = 200) => route.fulfill({ status, json })

    if (path === '/auth/me') return api.signedIn ? reply(api.user) : reply({ error: 'Not authenticated.' }, 401)
    if (path === '/auth/login' || path === '/auth/register') { api.signedIn = true; return reply(api.user) }
    if (path === '/auth/logout') { api.signedIn = false; return reply({ ok: true }) }
    if (path === '/games' && method === 'GET') return api.gamesFail ? reply({ error: 'Down' }, 500) : reply(api.games)
    if (path === '/games') return reply({ id: 7 }, 201)
    if (path === '/admin/config') return reply({ max_active_games: 5 })
    if (path === '/admin/users') return reply(api.users)

    const recap = path.match(/^\/recap\/(\d+)(?:\/(\d+))?(\/actions)?$/)
    if (recap && api.recapFails) return reply({ error: 'Failed to load recap.' }, 500)
    if (recap && recap[3]) return reply(api.game.replay(Number(recap[2])))
    if (recap && recap[2]) return api.game.done.has(Number(recap[2])) ? reply(api.game.digest(Number(recap[2]))) : reply({ error: 'Not found.' }, 404)
    if (recap) return reply(api.game.history())

    if (!api.game) return reply({ error: 'Game not found.' }, 404)
    const as = () => api.game.response(api.user.id, { isAdmin: !!api.user.is_admin })
    if (/^\/games\/\d+$/.test(path)) return reply(as())
    if (path.endsWith('/action')) {
      api.game.sent.push(body)
      if (api.game.failNext) {
        const { status, error } = api.game.failNext
        api.game.failNext = null
        return reply({ error }, status)
      }
      if (body.type === 'bot_play') api.game.step()
      else if (body.type === 'redeal') api.game.redeal()
      else if (body.type === 'take_seat_back') api.game.players.find(p => p.user_id === api.user.id).stand_in = null
      else if (body.type === 'leave_after_hand') {
        const target = body.payload.user_id ?? api.user.id
        api.game.players.find(p => p.user_id === target).leave_after_hand = body.payload.on
      } else if (!['leave_now', 'replace_with_bot', 'rewind_play', 'rewind_trick'].includes(body.type)) {
        try { api.game.act(body.type, body.act_as ?? api.user.id, body.payload) } catch (e) { return reply({ error: e.message }, 400) }
      }
      return reply({ ok: true })
    }
    if (path.endsWith('/settings')) {
      const { log_change, ...changed } = body
      Object.assign(api.game.settings, changed)
      return reply({ ok: true, settings: api.game.settings })
    }
    if (path.endsWith('/end')) { api.game.status = 'complete'; return reply({ ok: true }) }
    return reply({ ok: true })
  })
  return api
}

// Waits until every request the page has sent is answered and drawn. The clock is
// frozen, so a timer that starts after a late reply would otherwise never run.
export async function settle(page) {
  await expect.poll(() => waiting.get(page).size).toBe(0)
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise(done => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = done
        port2.postMessage(null)
      })
    }
  })
}

const waiting = new WeakMap()   // page -> its requests with no answer yet
function trackRequests(page) {
  const open = new Set()
  waiting.set(page, open)
  page.on('request', r => { if (r.url().includes('/api/')) open.add(r) })
  page.on('requestfinished', r => open.delete(r))
  page.on('requestfailed', r => open.delete(r))
}

// Moves the page's clock on, so polls and timers run without real waiting.
export async function pass(page, ms) {
  await page.clock.runFor(ms)
}

const OPENED_AT = new Date('2026-12-29T20:00:00Z')

export async function openGame(page, options) {
  // The clock stands still until a test moves it. If it ran, a slow machine would
  // reach timers (a bot's next card, a poll) that a fast one does not.
  await page.clock.install({ time: OPENED_AT })
  await page.clock.pauseAt(OPENED_AT)
  trackRequests(page)
  const api = await mockApi(page, options)
  await page.goto('/#/game/7', { waitUntil: 'networkidle' })
  return api
}
