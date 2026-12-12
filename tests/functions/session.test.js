import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createTestDb, cookieFor } from './helpers.js'
import { getSessionToken, getUser, sessionCookie } from '../../functions/api/_helpers.js'
import { onRequestPost as logout } from '../../functions/api/auth/logout.js'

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
