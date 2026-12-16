import { getPlatformProxy } from 'wrangler'
import { readdirSync, readFileSync } from 'node:fs'
import { onRequestPost as actionHandler } from '../../functions/api/games/[id]/action.js'
import { SESSION_COOKIE } from '../../functions/api/_helpers.js'
import { onRequestPost as fillWithBots } from '../../functions/api/games/[id]/fill-with-bots.js'
import { onRequestGet as gameGet } from '../../functions/api/games/[id]/index.js'
import { getNextActor, applyBotDecision } from '../../functions/api/_botHelpers.js'
import { getPlayerView, createDeck } from '../../shared/gameEngine.js'
import { loadSeats } from '../../functions/api/_seats.js'
import { vi } from 'vitest'

// Seat 1 holds six 7s, 8s, and 9s of Clubs and Spades: a misdeal.
export const MISDEAL_DEAL = {
  blind: ['10D', 'KD'],
  hands: [
    ['QC', 'QS', 'QH', 'QD', 'JC', 'JS'],
    ['7C', '8C', '9C', '7S', '8S', '9S'],
    ['JH', 'JD', 'AD', '9D', '8D', '7D'],
    ['AC', '10C', 'KC', 'AS', '10S', 'KS'],
    ['AH', '10H', 'KH', '9H', '8H', '7H'],
  ],
}

// MISDEAL_DEAL with seat 1's 9S swapped for seat 3's KS, so no seat qualifies.
export const PLAIN_DEAL = {
  blind: ['10D', 'KD'],
  hands: [
    ['QC', 'QS', 'QH', 'QD', 'JC', 'JS'],
    ['7C', '8C', '9C', '7S', '8S', 'KS'],
    ['JH', 'JD', 'AD', '9D', '8D', '7D'],
    ['AC', '10C', 'KC', 'AS', '10S', '9S'],
    ['AH', '10H', 'KH', '9H', '8H', '7H'],
  ],
}

// The Math.random values that make the engine's shuffle of createDeck() give
// `deal` (blind first, then each seat's six cards). Position i is final once
// step i swaps the target card into it, so each step picks that card's index.
function shuffleValuesFor(deal) {
  const target = [...deal.blind, ...deal.hands.flat()]
  const deck = createDeck().map(card => card.id)
  const values = []
  for (let i = deck.length - 1; i > 0; i--) {
    const j = deck.indexOf(target[i])
    if (j < 0 || j > i) throw new Error(`rigDeals: card ${target[i]} cannot reach position ${i}`)
    values.push((j + 0.5) / (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return values
}

// Makes the next shuffles deal `deals` in order. A null deal is a real random
// deal. Once the rigged deals are used up, Math.random is real again.
// Returns the spy; call mockRestore() on it when the test ends.
// The shuffle must be the only Math.random caller while deals are rigged, so
// the helpers in this file name users and sessions with crypto.randomUUID().
export function rigDeals(...deals) {
  const realRandom = Math.random
  const queue = []
  for (const deal of deals) {
    if (deal === null) {
      for (let i = 0; i < 31; i++) queue.push(null)
    } else {
      queue.push(...shuffleValuesFor(deal))
    }
  }
  return vi.spyOn(Math, 'random').mockImplementation(() => {
    const value = queue.shift()
    if (value === undefined || value === null) return realRandom()
    return value
  })
}

// Splits a migration file into single statements. Comment lines are dropped
// first so that a semicolon inside a comment cannot split a statement.
function splitStatements(sql) {
  const withoutComments = sql
    .split('\n')
    .filter(line => !line.trim().startsWith('--'))
    .join('\n')
  return withoutComments
    .split(';')
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(s => s.length > 0)
}

// In-memory D1 with every migration applied.
export async function createTestDb() {
  const proxy = await getPlatformProxy({ persist: false })
  const DB = proxy.env.DB
  const files = readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = readFileSync(`migrations/${file}`, 'utf8')
    for (const statement of splitStatements(sql)) {
      await DB.prepare(statement).run()
    }
  }
  return { DB, dispose: () => proxy.dispose() }
}

let userCounter = 0

export async function cookieFor(DB, userId) {
  const token = `test-session-${userId}-${Date.now()}-${crypto.randomUUID()}`
  const expires = new Date(Date.now() + 3600 * 1000).toISOString()
  await DB.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(token, userId, expires).run()
  return `${SESSION_COOKIE}=${token}`
}

async function createPlayBotUser(DB) {
  userCounter++
  const name = `tester-${userCounter}-${crypto.randomUUID().slice(0, 8)}`
  const result = await DB.prepare(
    "INSERT INTO users (username, password_hash, salt, is_bot, bot_type) VALUES (?, 'x', ?, 1, 'play')"
  ).bind(name, `test-salt-${name}`).run()
  return result.meta.last_row_id
}

// Creates an active game with five seats and hand 1 dealt. All five users are
// play bots, including the one who owns the session. The hand is advanced by the
// real fill-with-bots handler, so it stops at the first point where the next
// move is a bot_play (or earlier if a no-pick variant redeals).
export async function seedGame(DB, { noPickVariant = 'leasters' } = {}) {
  const userId = await createPlayBotUser(DB)
  // misdeal is off so a random deal never becomes a misdeal redeal, which
  // happens about once in 2,150 deals and would make tests flaky.
  const settings = {
    no_pick_variant: noPickVariant, doubler_multiplier: 1, is_test_mode: false,
    reveal_partner: false, double_on_bump: true, misdeal: false,
  }
  const game = await DB.prepare(
    "INSERT INTO games (name, settings_json, created_by, admin_user_id) VALUES ('test game', ?, ?, ?)"
  ).bind(JSON.stringify(settings), userId, userId).run()
  const gameId = game.meta.last_row_id
  await DB.prepare('INSERT INTO game_players (game_id, user_id, seat) VALUES (?, ?, 0)')
    .bind(gameId, userId).run()

  const cookie = await cookieFor(DB, userId)
  const response = await fillWithBots({
    request: new Request('http://test/fill', { method: 'POST', headers: { Cookie: cookie } }),
    env: { DB },
    params: { id: String(gameId) },
  })
  if (response.status !== 200) {
    throw new Error(`seedGame: fill-with-bots returned ${response.status}: ${await response.text()}`)
  }
  return { gameId, userId, cookie }
}

// Creates a human (is_bot 0) user with a session.
export async function createHuman(DB) {
  userCounter++
  const name = `human-${userCounter}-${crypto.randomUUID().slice(0, 8)}`
  const result = await DB.prepare(
    "INSERT INTO users (username, password_hash, salt, is_bot) VALUES (?, 'x', ?, 0)"
  ).bind(name, `test-salt-${name}`).run()
  const userId = result.meta.last_row_id
  return { userId, cookie: await cookieFor(DB, userId) }
}

// Creates an active game with `humans` human seats (0..n-1) and bots in the rest.
// humans[0] creates the game and is its admin. Started by the real fill-with-bots handler.
export async function seedHumanGame(DB, { humans = 2, noPickVariant = 'leasters', settings: settingsOverride = {} } = {}) {
  const people = []
  for (let i = 0; i < humans; i++) people.push(await createHuman(DB))
  // misdeal is off by default for the same reason as in seedGame; a test
  // that needs it passes settings: { misdeal: true }.
  const settings = {
    no_pick_variant: noPickVariant, doubler_multiplier: 1, is_test_mode: false,
    reveal_partner: false, double_on_bump: true, misdeal: false,
    ...settingsOverride,
  }
  const game = await DB.prepare(
    "INSERT INTO games (name, settings_json, created_by, admin_user_id) VALUES ('test game', ?, ?, ?)"
  ).bind(JSON.stringify(settings), people[0].userId, people[0].userId).run()
  const gameId = game.meta.last_row_id
  for (let seat = 0; seat < people.length; seat++) {
    await DB.prepare(
      "INSERT INTO game_players (game_id, user_id, seat, last_seen_at) VALUES (?, ?, ?, datetime('now'))"
    ).bind(gameId, people[seat].userId, seat).run()
  }
  const response = await fillWithBots({
    request: new Request('http://test/fill', { method: 'POST', headers: { Cookie: people[0].cookie } }),
    env: { DB },
    params: { id: String(gameId) },
  })
  if (response.status !== 200) {
    throw new Error(`seedHumanGame: fill-with-bots returned ${response.status}: ${await response.text()}`)
  }
  return { gameId, humans: people }
}

// Calls any [id] handler with a JSON body and a session cookie.
export async function callHandler(handler, DB, gameId, { method = 'POST', body, cookie } = {}) {
  const headers = { Cookie: cookie }
  const init = { method, headers }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  return handler({
    request: new Request('http://test/handler', init),
    env: { DB },
    params: { id: String(gameId) },
  })
}

// Calls the GET handler for a game and returns the parsed JSON.
export async function getGame(DB, gameId, cookie) {
  const res = await callHandler(gameGet, DB, gameId, { method: 'GET', cookie })
  return res.json()
}

export async function post(DB, gameId, body, cookie) {
  return actionHandler({
    request: new Request('http://test/action', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env: { DB },
    params: { id: String(gameId) },
  })
}

// Wraps DB so that the first game_state SELECT runs, then waits. `reached`
// resolves once that read has happened; call `release()` to let the request go
// on with its (now possibly stale) copy of the state.
export function pauseAfterStateRead(DB) {
  let signalReached
  let release
  const reached = new Promise(resolve => { signalReached = resolve })
  const released = new Promise(resolve => { release = resolve })
  let paused = false

  const wrapped = new Proxy(DB, {
    get(target, prop) {
      if (prop !== 'prepare') {
        const value = target[prop]
        if (typeof value === 'function') return value.bind(target)
        return value
      }
      return sql => {
        const statement = target.prepare(sql)
        const isStateRead = !paused && /^\s*SELECT[\s\S]*FROM game_state/i.test(sql)
        if (!isStateRead) return statement
        paused = true
        return {
          bind: (...args) => {
            const bound = statement.bind(...args)
            return {
              first: async () => {
                const row = await bound.first()
                signalReached()
                await released
                return row
              },
            }
          },
        }
      }
    },
  })

  return { DB: wrapped, reached, release }
}

// join and fill read the seat list with this query.
export const SEATS_READ = /^\s*SELECT seat, user_id FROM game_players WHERE game_id = \? ORDER BY seat/i
// loadSeats (used by leave) reads the seats with this query.
export const LOAD_SEATS_READ = /^\s*SELECT gp\.user_id, gp\.seat, gp\.stand_in/i

// Wraps DB so that the first all() read whose SQL matches `pattern` runs, then
// waits, like pauseAfterStateRead.
export function pauseAfterSeatsRead(DB, pattern = SEATS_READ) {
  let signalReached
  let release
  const reached = new Promise(resolve => { signalReached = resolve })
  const released = new Promise(resolve => { release = resolve })
  let paused = false

  const wrapped = new Proxy(DB, {
    get(target, prop) {
      if (prop !== 'prepare') {
        const value = target[prop]
        if (typeof value === 'function') return value.bind(target)
        return value
      }
      return sql => {
        const statement = target.prepare(sql)
        const isSeatsRead = !paused && pattern.test(sql)
        if (!isSeatsRead) return statement
        paused = true
        return {
          bind: (...args) => {
            const bound = statement.bind(...args)
            return {
              all: async () => {
                const rows = await bound.all()
                signalReached()
                await released
                return rows
              },
            }
          },
        }
      }
    },
  })

  return { DB: wrapped, reached, release }
}

// Wraps DB so that after every game_state SELECT a different writer "wins":
// the version is bumped, so the reading request's commit always conflicts.
export function conflictOnEveryStateRead(DB) {
  return new Proxy(DB, {
    get(target, prop) {
      if (prop !== 'prepare') {
        const value = target[prop]
        if (typeof value === 'function') return value.bind(target)
        return value
      }
      return sql => {
        const statement = target.prepare(sql)
        if (!/^\s*SELECT[\s\S]*FROM game_state/i.test(sql)) return statement
        return {
          bind: (...args) => {
            const bound = statement.bind(...args)
            return {
              first: async () => {
                const row = await bound.first()
                await target.prepare('UPDATE game_state SET version = version + 1').run()
                return row
              },
            }
          },
        }
      }
    },
  })
}

// Wraps DB so that the first batch that starts a game (the one that inserts
// into hands) gets one more statement at its end, an INSERT that breaks a NOT
// NULL constraint. D1 then rolls the whole batch back, just as for any real
// failure. Every other batch runs unchanged.
export function failStartBatch(DB) {
  const handInserts = new WeakSet()
  let failed = false
  return new Proxy(DB, {
    get(target, prop) {
      if (prop === 'prepare') {
        return sql => {
          const statement = target.prepare(sql)
          if (!/^\s*INSERT INTO hands\b/i.test(sql)) return statement
          return {
            bind: (...args) => {
              const bound = statement.bind(...args)
              handInserts.add(bound)
              return bound
            },
          }
        }
      }
      if (prop === 'batch') {
        return statements => {
          const startsGame = statements.some(st => handInserts.has(st))
          if (failed || !startsGame) return target.batch(statements)
          failed = true
          const breaksNotNull = target.prepare('INSERT INTO games (name, created_by) VALUES (NULL, 1)')
          return target.batch([...statements, breaksNotNull])
        }
      }
      const value = target[prop]
      if (typeof value === 'function') return value.bind(target)
      return value
    },
  })
}

// Seeds a game and plays hand 1 with bot_play until it has `plays` play_card
// rows (30 completes the hand). The deal is random, and a few deals wedge the
// engine with a 400 "has no legal cards to play" (existing bug, tracked as #226).
// Only that exact error retires the game and seeds a new one; any other non-200
// response throws, so a real regression is never mistaken for a bad deal.
export async function seedDrivenGame(DB, plays, options) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const game = await seedGame(DB, options)
    let stuck = false
    while (!stuck) {
      const done = await DB.prepare(
        "SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ? AND hand_number = 1 AND type = 'play_card'"
      ).bind(game.gameId).first()
      if (done.n >= plays) return game
      const res = await post(DB, game.gameId, { type: 'bot_play' }, game.cookie)
      if (res.status !== 200) {
        const text = await res.text()
        const knownWedge = res.status === 400 && /has no legal cards to play/.test(text)
        if (!knownWedge) throw new Error(`seedDrivenGame: bot_play returned ${res.status}: ${text}`)
        stuck = true
      }
    }
    await DB.prepare("UPDATE games SET status = 'complete' WHERE id = ?").bind(game.gameId).run()
  }
  throw new Error('seedDrivenGame: no playable deal found')
}

export async function count(DB, sql, ...args) {
  const row = await DB.prepare(sql).bind(...args).first()
  return row.n
}

export async function readState(DB, gameId) {
  const row = await DB.prepare(
    'SELECT state_json, version FROM game_state WHERE game_id = ?'
  ).bind(gameId).first()
  return { state: JSON.parse(row.state_json), version: row.version }
}

// Plays a game forward until `done()` is true. Human actors act with the bot
// strategy's decision (posted with their own cookie); bot cards, and cards of
// stand-in seats, are driven with bot_play as humans[0]. Stops quietly if the game is no longer active.
export async function driveUntil(DB, gameId, humans, done, maxSteps = 400) {
  for (let step = 0; step < maxSteps; step++) {
    if (await done()) return
    const game = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
    if (game.status !== 'active') return
    const { state } = await readState(DB, gameId)
    const actor = getNextActor(state)
    const standIns = new Set(
      (await loadSeats(DB, gameId)).filter(seat => seat.stand_in !== null).map(seat => seat.user_id)
    )
    const human = standIns.has(actor) ? undefined : humans.find(h => String(h.userId) === actor)
    let body = null
    let cookie = humans[0].cookie
    if (human) {
      const { actionType, payload } = applyBotDecision(state, actor, getPlayerView(state, actor))
      body = { type: actionType, payload }
      cookie = human.cookie
    } else if (state.phase === 'playing') {
      body = { type: 'bot_play' }
    }
    if (!body) throw new Error(`driveUntil: nothing to do in phase ${state.phase}`)
    const res = await post(DB, gameId, body, cookie)
    if (res.status !== 200) throw new Error(`driveUntil: ${body.type} returned ${res.status}: ${await res.text()}`)
  }
  throw new Error('driveUntil: ran out of steps')
}
