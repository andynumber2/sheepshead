// Shared helpers for Pages Functions

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function err(message, status = 400) {
  return json({ error: message }, status)
}

// Name of the login cookie. It is app-specific because cookies are shared by
// every app on the same host (all ports on localhost), so a generic name like
// `session` can collide with another app's cookie.
export const SESSION_COOKIE = 'sheepshead_session'

// A login ends after this long without use. The database decides whether a login
// is valid; the cookie only has to last as long.
const LOGIN_SECONDS = 30 * 24 * 60 * 60
const RENEW_AFTER_SECONDS = 24 * 60 * 60

const secondsFromNow = seconds => new Date(Date.now() + seconds * 1000).toISOString()

export const newLoginExpiry = () => secondsFromNow(LOGIN_SECONDS)

// Returns the response, with the login extended if it was last extended more
// than a day ago. Used by the requests a client makes for as long as someone has
// the app open, so nobody is logged out in the middle of a game.
export async function renewLogin(response, request, DB, user) {
  const renewBefore = secondsFromNow(LOGIN_SECONDS - RENEW_AFTER_SECONDS)
  if (user.expires_at >= renewBefore) return response
  const token = getSessionToken(request)
  await DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ? AND expires_at < ?')
    .bind(newLoginExpiry(), token, renewBefore).run()
  response.headers.append('Set-Cookie', sessionCookie(token))
  return response
}

// Returns the value of the cookie named exactly SESSION_COOKIE, or null. Other
// cookies, including ones whose names end in "session", are ignored.
export function getSessionToken(request) {
  const header = request.headers.get('Cookie') ?? ''
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    if (part.slice(0, eq).trim() !== SESSION_COOKIE) continue
    const value = part.slice(eq + 1).trim()
    if (value) return value
  }
  return null
}

// Retrieve the current user from the session cookie
export async function getUser(request, DB) {
  const token = getSessionToken(request)
  if (!token) return null

  const now = new Date().toISOString()
  const row = await DB.prepare(
    `SELECT s.user_id, s.expires_at, u.username, u.is_admin, u.is_bot
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ?`
  ).bind(token, now).first()

  return row ?? null
}

export async function requireUser(request, DB) {
  const user = await getUser(request, DB)
  if (!user) throw new AuthError('Not authenticated.')
  return user
}

export async function requireAdmin(request, DB) {
  const user = await requireUser(request, DB)
  if (!user.is_admin) throw new AuthError('Admin access required.')
  return user
}

export class AuthError extends Error {}

// PBKDF2-SHA256 password hashing via Web Crypto
export async function hashPassword(password, saltHex) {
  const enc = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']
  )
  const salt = hexToBytes(saltHex)
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 },
    keyMaterial,
    256
  )
  return bytesToHex(new Uint8Array(bits))
}

export function randomHex(bytes = 32) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)))
}

function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

export function sessionCookie(token, expire = false) {
  if (expire) {
    return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  }
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${LOGIN_SECONDS}`
}

/**
 * Returns [start, end] in UTC bounding "today" in the given timezone. Both use the format
 * of SQLite's datetime('now'), because recorded_at is compared with them as text.
 * Uses Intl for DST-correct boundary calculation.
 *
 * @param {string} timezone  IANA timezone name, e.g. 'America/Chicago'
 * @returns {[string, string]}
 */
export function getDayScoreRange(timezone) {
  const now = new Date()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now)
  const [y, m, d] = today.split('-').map(Number)
  const start = _localMidnightUTC(y, m, d,     timezone)
  const end   = _localMidnightUTC(y, m, d + 1, timezone)
  return [_sqliteDatetime(start), _sqliteDatetime(end)]
}

function _sqliteDatetime(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ')
}

// SQL condition that is true unless the game is a test game. Test games keep their
// own scores, but those must not reach day or lifetime scores. `gameId` is a column
// name or a placeholder, never a value.
export function notTestGameSql(gameId) {
  return `(SELECT json_extract(settings_json, '$.is_test_mode') FROM games WHERE id = ${gameId}) IS NOT 1`
}

const DAY_MS = 24 * 60 * 60 * 1000

// The first moment of a date in the timezone. The offset from UTC can be different before
// and after it, when the clocks change that day, so this tries both. A day whose midnight
// is skipped starts when the clocks change.
function _localMidnightUTC(y, m, d, timezone) {
  // Date.UTC handles a day past the end of the month: day 32 is in the next month.
  const midnight = Date.UTC(y, m - 1, d)
  const offsets = [midnight - DAY_MS, midnight + DAY_MS].map(time => _localTime(time, timezone) - time)
  const inThatDay = offsets
    .map(offset => midnight - offset)
    .filter(time => _localTime(time, timezone) >= midnight)
  return new Date(Math.min(...inThatDay))
}

// What a clock in the timezone shows at `time`, as if that reading were UTC.
function _localTime(time, timezone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(time))
  const read = type => Number(parts.find(part => part.type === type).value)
  return Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'), read('second'))
}

let cachedScoreTimezone = null

export async function getScoreTimezone(db) {
  if (cachedScoreTimezone) return cachedScoreTimezone
  const row = await db.prepare(
    "SELECT value FROM config WHERE key = 'score_timezone'"
  ).first()
  cachedScoreTimezone = row?.value ?? 'America/Chicago'
  return cachedScoreTimezone
}
