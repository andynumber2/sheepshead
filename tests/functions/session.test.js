import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createTestDb, cookieFor, seedHumanGame } from './helpers.js'
import { getSessionToken, getUser, sessionCookie } from '../../functions/api/_helpers.js'
import { onRequestPost as logout } from '../../functions/api/auth/logout.js'
import { onRequestGet as me } from '../../functions/api/auth/me.js'
import { onRequest as games } from '../../functions/api/games/index.js'
import { onRequestGet as game } from '../../functions/api/games/[id]/index.js'

function requestWithCookie(cookie) {
  return new Request('http://localhost/api/auth/me', { headers: { Cookie: cookie } })
}

describe('getSessionToken', () => {
  it('reads the cookie named exactly sheepshead_session', () => {
    expect(getSessionToken(requestWithCookie('sheepshead_session=abc'))).toBe('abc')
  })

  it('ignores a cookie whose name only ends in session', () => {
    expect(getSessionToken(requestWithCookie('rl_session=analytics; sheepshead_session=abc'))).toBe('abc')
  })

  it('ignores a plain session cookie from another app', () => {
    expect(getSessionToken(requestWithCookie('session=other-app'))).toBeNull()
  })

  it('returns null with no Cookie header', () => {
    expect(getSessionToken(new Request('http://localhost/'))).toBeNull()
  })
})

describe('sessionCookie', () => {
  it('sets the sheepshead_session cookie', () => {
    expect(sessionCookie('abc')).toMatch(/^sheepshead_session=abc;/)
  })

  it('lasts 30 days', () => {
    expect(sessionCookie('abc')).toMatch(/Max-Age=2592000$/)
  })

  it('clears the sheepshead_session cookie', () => {
    expect(sessionCookie(null, true)).toMatch(/^sheepshead_session=;.*Max-Age=0/)
  })
})

describe('session lookups with a lookalike cookie ahead of session', () => {
  let DB, dispose, userId

  beforeAll(async () => {
    ({ DB, dispose } = await createTestDb())
    const result = await DB.prepare(
      "INSERT INTO users (username, password_hash, salt) VALUES ('cookie-user', 'x', 'cookie-salt')"
    ).run()
    userId = result.meta.last_row_id
  })

  afterAll(() => dispose())

  it('getUser finds the logged-in user', async () => {
    const cookie = await cookieFor(DB, userId)
    const user = await getUser(requestWithCookie(`rl_session=analytics; session=other-app; ${cookie}`), DB)
    expect(user?.user_id).toBe(userId)
  })

  it('logout deletes the real session', async () => {
    const cookie = await cookieFor(DB, userId)
    const token = cookie.slice('sheepshead_session='.length)
    await logout({ request: requestWithCookie(`rl_session=analytics; session=other-app; ${cookie}`), env: { DB } })
    const row = await DB.prepare('SELECT id FROM sessions WHERE id = ?').bind(token).first()
    expect(row).toBeNull()
  })
})

describe('login renewal', () => {
  const DAY = 24 * 60 * 60 * 1000
  let DB, dispose, gameId, player, token

  beforeAll(async () => {
    ({ DB, dispose } = await createTestDb())
    const seeded = await seedHumanGame(DB, { humans: 2 })
    gameId = seeded.gameId
    player = seeded.humans[0]
    token = getSessionToken(requestWithCookie(player.cookie))
  })

  afterAll(() => dispose())

  const setTimeLeft = ms => DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(new Date(Date.now() + ms).toISOString(), token).run()
  const expiresAt = async () => (await DB.prepare('SELECT expires_at FROM sessions WHERE id = ?').bind(token).first()).expires_at
  const daysLeft = async () => (Date.parse(await expiresAt()) - Date.now()) / DAY

  // What a client calls while someone uses the app: at the start, in the lobby, and at a table.
  const screens = [['the app start', me], ['the lobby', games], ['a game', game]]

  it.each(screens)('%s extends a login that is about to end, in the database and in the cookie', async (_, handler) => {
    await setTimeLeft(60 * 1000)
    const res = await handler({ request: requestWithCookie(player.cookie), env: { DB }, params: { id: String(gameId) } })
    expect(res.status).toBe(200)
    expect(await daysLeft()).toBeCloseTo(30, 2)
    expect(res.headers.get('Set-Cookie')).toBe(sessionCookie(token))
  })

  it.each(screens)('%s writes nothing when the login was renewed less than a day ago', async (_, handler) => {
    await setTimeLeft(29 * DAY + 60 * 1000)
    const before = await expiresAt()
    const res = await handler({ request: requestWithCookie(player.cookie), env: { DB }, params: { id: String(gameId) } })
    expect(res.status).toBe(200)
    expect(await expiresAt()).toBe(before)
    expect(res.headers.get('Set-Cookie')).toBeNull()
  })

  it.each(screens)('%s does not bring back a login that has ended', async (_, handler) => {
    await setTimeLeft(-1000)
    const before = await expiresAt()
    const res = await handler({ request: requestWithCookie(player.cookie), env: { DB }, params: { id: String(gameId) } })
    expect(res.status).toBe(401)
    expect(await expiresAt()).toBe(before)
    expect(res.headers.get('Set-Cookie')).toBeNull()
  })
})
