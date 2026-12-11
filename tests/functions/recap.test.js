import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import { createTestDb, seedDrivenGame, cookieFor } from './helpers.js'
import { onRequestGet as digestGet } from '../../functions/api/recap/[gameId]/[handNumber].js'
import { onRequestGet as actionsGet } from '../../functions/api/recap/[gameId]/[handNumber]/actions.js'

let DB
let dispose

beforeEach(async () => {
  const db = await createTestDb()
  DB = db.DB
  dispose = db.dispose
})

afterEach(async () => {
  vi.restoreAllMocks()
  await dispose()
})

function recapRequest(handler, gameId, cookie) {
  return handler({
    request: new Request('http://test/recap', { headers: { Cookie: cookie } }),
    env: { DB },
    params: { gameId: String(gameId), handNumber: '1' },
  })
}

describe('recap failures', () => {
  test('digest endpoint returns JSON 500 when the action log is corrupt', async () => {
    const { gameId, cookie } = await seedDrivenGame(DB, 30)
    const first = await DB.prepare(
      "SELECT user_id, payload_json FROM hand_actions WHERE game_id = ? AND hand_number = 1 AND type = 'play_card' ORDER BY seq LIMIT 1"
    ).bind(gameId).first()
    await DB.prepare(
      "INSERT INTO hand_actions (game_id, hand_number, seq, type, user_id, payload_json) VALUES (?, 1, 1000, 'play_card', ?, ?)"
    ).bind(gameId, first.user_id, first.payload_json).run()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await recapRequest(digestGet, gameId, cookie)

    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('Failed to load recap.')
    expect(spy).toHaveBeenCalled()
  })

  test('actions endpoint returns JSON 500 on malformed payload_json', async () => {
    const { gameId, cookie } = await seedDrivenGame(DB, 30)
    await DB.prepare(
      "UPDATE hand_actions SET payload_json = 'not json{' WHERE id = (SELECT id FROM hand_actions WHERE game_id = ? AND hand_number = 1 AND type = 'play_card' LIMIT 1)"
    ).bind(gameId).run()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await recapRequest(actionsGet, gameId, cookie)

    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('Failed to load recap.')
    expect(spy).toHaveBeenCalled()
  })
})

describe('recap authentication', () => {
  test.each([
    ['digest', digestGet],
    ['actions', actionsGet],
  ])('%s endpoint returns 401 without a session cookie', async (_name, handler) => {
    const { gameId } = await seedDrivenGame(DB, 30)
    const res = await handler({
      request: new Request('http://test/recap'),
      env: { DB },
      params: { gameId: String(gameId), handNumber: '1' },
    })
    expect(res.status).toBe(401)
    expect((await res.json()).error).toBe('Not authenticated.')
  })

  test.each([
    ['digest', digestGet],
    ['actions', actionsGet],
  ])('%s endpoint serves a logged-in user who is not in the game', async (_name, handler) => {
    const { gameId } = await seedDrivenGame(DB, 30)
    const outsider = await DB.prepare(
      "INSERT INTO users (username, password_hash, salt, is_bot) VALUES ('outsider', 'x', 'salt-outsider', 0)"
    ).run()
    const cookie = await cookieFor(DB, outsider.meta.last_row_id)

    const res = await recapRequest(handler, gameId, cookie)

    expect(res.status).toBe(200)
  })
})
