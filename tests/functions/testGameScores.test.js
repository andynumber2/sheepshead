// Test games keep their own scores but never change day or lifetime scores (#250).
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createTestDb, count, driveUntil, getGame, readState, seedHumanGame } from './helpers.js'
import { getDayScoreRange } from '../../functions/api/_helpers.js'
import { onRequestGet as meGet } from '../../functions/api/auth/me.js'
import { onRequestGet as usersGet } from '../../functions/api/admin/users/index.js'
import { onRequest as userHandler } from '../../functions/api/admin/users/[id]/index.js'
import { onRequestGet as recapGet } from '../../functions/api/recap/[gameId]/[handNumber].js'

let DB
let dispose

beforeAll(async () => {
  const created = await createTestDb()
  DB = created.DB
  dispose = created.dispose
})

afterAll(() => dispose())

// Plays hand 1 to the end and returns everything that shows a score.
async function playOneHand(isTestMode) {
  const { gameId, humans } = await seedHumanGame(DB, {
    humans: 1, settings: { is_test_mode: isTestMode },
  })
  const { userId, cookie } = humans[0]
  await DB.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').bind(userId).run()
  await driveUntil(DB, gameId, humans, async () => {
    const { state } = await readState(DB, gameId)
    return state.handNumber > 1
  })

  const request = new Request('http://test/scores', { headers: { Cookie: cookie } })
  const { results: deltas } = await DB.prepare(
    'SELECT user_id, delta FROM score_events WHERE game_id = ? AND hand_number = 1'
  ).bind(gameId).all()
  const me = await (await meGet({ request, env: { DB } })).json()
  const users = await (await usersGet({ request, env: { DB } })).json()
  const user = await (await userHandler({ request, env: { DB }, params: { id: String(userId) } })).json()
  const recap = await recapGet({ request, env: { DB }, params: { gameId: String(gameId), handNumber: '1' } })
  const game = await getGame(DB, gameId, cookie)
  return { gameId, userId, deltas, me, users, user, recap, game }
}

test('the day range uses the same text format as recorded_at', () => {
  for (const bound of getDayScoreRange('America/Chicago')) {
    expect(bound).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  }
})

describe('test game scores', () => {
  // Runs first: the bots it seats must still have no scores from a normal game.
  test('a test game hand leaves day and lifetime scores unchanged', async () => {
    const { deltas, me, users, user, recap, game } = await playOneHand(true)

    expect(deltas).toHaveLength(5)
    expect(deltas.some(row => row.delta !== 0)).toBe(true)
    for (const { user_id: id, delta } of deltas) {
      const player = game.players.find(p => p.user_id === id)
      expect(player).toMatchObject({ score: delta, day_score: 0, lifetime_score: 0 })
      expect(users.find(u => u.id === id)).toMatchObject({ day_score: 0, lifetime_score: 0 })
    }
    expect(me).toMatchObject({ todayScore: 0, lifetimeScore: 0 })
    expect(user).toMatchObject({ todayScore: 0, lifetimeScore: 0 })
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM user_scores')).toBe(0)
    expect(recap.status).toBe(200)
  })

  test('a normal game hand still updates day and lifetime scores', async () => {
    const { userId, deltas, me, users, user, game } = await playOneHand(false)

    expect(deltas).toHaveLength(5)
    for (const { user_id: id, delta } of deltas) {
      const player = game.players.find(p => p.user_id === id)
      expect(player).toMatchObject({ score: delta, day_score: delta, lifetime_score: delta })
      expect(users.find(u => u.id === id)).toMatchObject({ day_score: delta, lifetime_score: delta })
    }
    const own = deltas.find(row => row.user_id === userId).delta
    expect(me).toMatchObject({ todayScore: own, lifetimeScore: own })
    expect(user).toMatchObject({ todayScore: own, lifetimeScore: own })
  })
})
