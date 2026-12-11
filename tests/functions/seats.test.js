import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { createTestDb, createHuman, seedHumanGame, callHandler, getGame } from './helpers.js'
import { onRequestPost as adminPost } from '../../functions/api/games/[id]/admin.js'

let DB
let dispose

beforeEach(async () => {
  const db = await createTestDb()
  DB = db.DB
  dispose = db.dispose
})

afterEach(async () => {
  await dispose()
})

describe('admin role', () => {
  test('migration backfills admin_user_id from created_by', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const row = await DB.prepare('SELECT admin_user_id FROM games WHERE id = ?').bind(gameId).first()
    expect(row.admin_user_id).toBe(humans[0].userId)
  })

  test('GET reports the admin from admin_user_id, not created_by', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await DB.prepare('UPDATE games SET admin_user_id = ? WHERE id = ?').bind(humans[1].userId, gameId).run()
    const game = await getGame(DB, gameId, humans[1].cookie)
    expect(game.admin_user_id).toBe(humans[1].userId)
    expect(game.is_admin).toBe(true)
    expect(game.players.find(p => p.user_id === humans[1].userId).is_game_admin).toBe(true)
  })

  test('admin hands the role to another seated human', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const res = await callHandler(adminPost, DB, gameId, { body: { user_id: humans[1].userId }, cookie: humans[0].cookie })
    expect(res.status).toBe(200)
    expect((await getGame(DB, gameId, humans[0].cookie)).admin_user_id).toBe(humans[1].userId)
  })

  test('non-admin cannot hand over the role', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const res = await callHandler(adminPost, DB, gameId, { body: { user_id: humans[1].userId }, cookie: humans[1].cookie })
    expect(res.status).toBe(403)
  })

  test('role cannot go to a bot or to someone not seated', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const bot = await DB.prepare(
      'SELECT gp.user_id FROM game_players gp JOIN users u ON u.id = gp.user_id WHERE gp.game_id = ? AND u.is_bot = 1 LIMIT 1'
    ).bind(gameId).first()
    const outsider = await createHuman(DB)
    for (const target of [bot.user_id, outsider.userId]) {
      const res = await callHandler(adminPost, DB, gameId, { body: { user_id: target }, cookie: humans[0].cookie })
      expect(res.status).toBe(400)
    }
  })
})
