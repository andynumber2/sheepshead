import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import { createTestDb, seedDrivenGame, seedHumanGame, createHuman, cookieFor, getGame, driveUntil } from './helpers.js'
import { onRequestGet as digestGet } from '../../functions/api/recap/[gameId]/[handNumber].js'
import { onRequestGet as listGet } from '../../functions/api/recap/[gameId]/index.js'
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

test('a hand still being played has no recap and no action list, not even for its own players', async () => {
  const { gameId, cookie } = await seedDrivenGame(DB, 3)
  for (const handler of [digestGet, actionsGet]) {
    const res = await recapRequest(handler, gameId, cookie)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not found.' })
  }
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

describe('hand result in the digest', () => {
  test('names winners whose score went up, with their card points', async () => {
    const { gameId, cookie } = await seedDrivenGame(DB, 30)
    const digest = await (await recapRequest(digestGet, gameId, cookie)).json()
    const up = digest.scores.filter(s => s.scoreDelta > 0).map(s => s.userId).sort()
    expect([...digest.result.winnerIds].sort()).toEqual(up)
    expect(digest.result.points).toBeGreaterThanOrEqual(0)
  })
})

describe('list of finished hands', () => {
  const list = async (gameId, cookie, query = '') => listGet({
    request: new Request(`http://test/recap${query}`, { headers: { Cookie: cookie } }),
    env: { DB },
    params: { gameId: String(gameId) },
  })
  // Hand 1 is finished and hand 2 is in progress. Hand 5 is a copy of hand 1,
  // because playing a second hand through the database is slow.
  async function twoFinishedHands() {
    const game = await seedDrivenGame(DB, 30)
    await DB.batch([
      "INSERT INTO hands (game_id, hand_number, variant, completed_at) SELECT game_id, 5, variant, completed_at FROM hands WHERE game_id = ? AND hand_number = 1",
      "INSERT INTO hand_actions (game_id, hand_number, seq, type, user_id, payload_json) SELECT game_id, 5, seq, type, user_id, payload_json FROM hand_actions WHERE game_id = ? AND hand_number = 1",
      "INSERT INTO hand_players (game_id, hand_number, seat, user_id) SELECT game_id, 5, seat, user_id FROM hand_players WHERE game_id = ? AND hand_number = 1",
    ].map(sql => DB.prepare(sql).bind(game.gameId)))
    return game
  }

  test('lists finished hands newest first, without the hand in progress', async () => {
    const { gameId, cookie } = await twoFinishedHands()
    const { hands, more } = await (await list(gameId, cookie)).json()
    expect(hands.map(h => h.handNumber)).toEqual([5, 1])
    expect(more).toBe(false)
    expect(hands[0].players).toHaveLength(5)
    expect(hands[0].result.winnerIds.length).toBeGreaterThan(0)
    expect(hands[0]).not.toHaveProperty('dealt')
    const digest = await (await recapRequest(digestGet, gameId, cookie)).json()
    expect(hands[1].result).toEqual(digest.result)
  })

  test('pages back in steps of 20', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1 })
    const deal = await DB.prepare("SELECT payload_json FROM hand_actions WHERE game_id = ? AND seq = 0").bind(gameId).first()
    for (let n = 101; n <= 125; n++) {
      await DB.batch([
        DB.prepare("INSERT INTO hands (game_id, hand_number, variant, completed_at) VALUES (?, ?, 'no_pick', datetime('now'))").bind(gameId, n),
        DB.prepare("INSERT INTO hand_actions (game_id, hand_number, seq, type, payload_json) VALUES (?, ?, 0, 'deal', ?)").bind(gameId, n, deal.payload_json),
      ])
    }
    const first = await (await list(gameId, humans[0].cookie)).json()
    expect(first.hands).toHaveLength(20)
    expect(first.hands[0]).toMatchObject({ handNumber: 125, variant: 'no_pick', result: null })
    expect(first.more).toBe(true)
    const second = await (await list(gameId, humans[0].cookie, '?before=106')).json()
    expect(second.hands.map(h => h.handNumber)).toEqual([105, 104, 103, 102, 101])
    expect(second.more).toBe(false)
  })

  test('one unreadable hand does not hide the others', async () => {
    const { gameId, cookie } = await seedDrivenGame(DB, 30)
    await DB.prepare("UPDATE hand_actions SET type = 'nonsense' WHERE game_id = ? AND hand_number = 1 AND seq = 3").bind(gameId).run()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await list(gameId, cookie)
    expect(res.status).toBe(200)
    expect((await res.json()).hands[0]).toMatchObject({ handNumber: 1, result: null })
  })

  test('needs a sign-in and a real game number', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1 })
    expect((await list(gameId, '')).status).toBe(401)
    expect((await list('abc', humans[0].cookie)).status).toBe(400)
    expect(await (await list(gameId, humans[0].cookie)).json()).toEqual({ hands: [], more: false })
  })
})

describe('a spectator', () => {
  test("never receives a card from anyone's hand, the blind, or the buried cards", async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1 })
    const spectator = await createHuman(DB)
    const phases = new Set()
    await driveUntil(DB, gameId, humans, async () => {
      const { state } = await getGame(DB, gameId, spectator.cookie)
      phases.add(state.phase)
      const hidden = [...Object.values(state.hands).flat(), ...state.buried, ...state.blind, ...(state.leasterBlind ?? [])]
      expect(hidden.every(c => c.hidden && c.id === 'HIDDEN')).toBe(true)
      expect(state.potentialBlitzes).toEqual([])
      if (!state.partnerRevealed) expect(state.partner).toBeNull()
      return state.phase === 'playing' && state.tricks.length === 2
    }, 100)
    expect(phases.has('playing')).toBe(true)
  })
})
