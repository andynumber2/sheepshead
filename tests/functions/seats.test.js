import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { createTestDb, createHuman, seedHumanGame, callHandler, getGame } from './helpers.js'
import { onRequestPost as adminPost } from '../../functions/api/games/[id]/admin.js'
import { onRequestPost as leavePost } from '../../functions/api/games/[id]/leave.js'
import { loadSeats, isPlayingHuman, isBotDriven } from '../../functions/api/_seats.js'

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

async function seedWaitingGame(DB, { humans, bots = 0 }) {
  // humans: array of { userId, joinedAt }; first one is the admin
  const settings = { no_pick_variant: 'leasters', doubler_multiplier: 1, is_test_mode: false, reveal_partner: false, double_on_bump: true }
  const game = await DB.prepare(
    "INSERT INTO games (name, status, settings_json, created_by, admin_user_id) VALUES ('waiting', 'waiting', ?, ?, ?)"
  ).bind(JSON.stringify(settings), humans[0].userId, humans[0].userId).run()
  const gameId = game.meta.last_row_id
  let seat = 0
  for (const h of humans) {
    await DB.prepare('INSERT INTO game_players (game_id, user_id, seat, joined_at) VALUES (?, ?, ?, ?)')
      .bind(gameId, h.userId, seat++, h.joinedAt).run()
  }
  for (let i = 0; i < bots; i++) {
    const b = await DB.prepare(
      "INSERT INTO users (username, password_hash, salt, is_bot, bot_type) VALUES (?, 'x', 's', 1, 'fill')"
    ).bind(`wbot-${gameId}-${i}`).run()
    await DB.prepare('INSERT INTO game_players (game_id, user_id, seat, joined_at) VALUES (?, ?, ?, ?)')
      .bind(gameId, b.meta.last_row_id, seat++, '2000-01-01 00:00:00').run()
  }
  return gameId
}

describe('seat helpers and leaving', () => {
  test('loadSeats applies overrides over stored rows', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const id = String(humans[1].userId)
    const seats = await loadSeats(DB, gameId, new Map([[id, { stand_in: 'left' }]]))
    const seat = seats.find(s => s.user_id === id)
    expect(seat.stand_in).toBe('left')
    expect(isPlayingHuman(seat)).toBe(false)
    expect(isBotDriven(seat)).toBe(true)
  })

  test('admin leaving a waiting game passes the role to the earliest joined human', async () => {
    const a = { ...(await createHuman(DB)), joinedAt: '2026-01-01 08:00:00' }
    const b = { ...(await createHuman(DB)), joinedAt: '2026-01-01 10:00:00' }
    const c = { ...(await createHuman(DB)), joinedAt: '2026-01-01 09:00:00' }
    const gameId = await seedWaitingGame(DB, { humans: [a, b, c], bots: 1 })
    const res = await callHandler(leavePost, DB, gameId, { cookie: a.cookie })
    expect(res.status).toBe(200)
    const row = await DB.prepare('SELECT admin_user_id, status FROM games WHERE id = ?').bind(gameId).first()
    expect(row.admin_user_id).toBe(c.userId)
    expect(row.status).toBe('waiting')
  })

  test('last human leaving a waiting game with bots ends it', async () => {
    const a = { ...(await createHuman(DB)), joinedAt: '2026-01-01 08:00:00' }
    const gameId = await seedWaitingGame(DB, { humans: [a], bots: 2 })
    const res = await callHandler(leavePost, DB, gameId, { cookie: a.cookie })
    expect(res.status).toBe(200)
    const row = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
    expect(row.status).toBe('complete')
  })

  test('leave in an active game is refused', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const res = await callHandler(leavePost, DB, gameId, { cookie: humans[1].cookie })
    expect(res.status).toBe(400)
  })
})
