import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { createTestDb, createHuman, seedHumanGame, callHandler } from './helpers.js'
import { onRequestPost as fillWithBots } from '../../functions/api/games/[id]/fill-with-bots.js'
import { onRequestPost as joinPost } from '../../functions/api/games/[id]/join.js'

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

async function readState(gameId) {
  const row = await DB.prepare('SELECT state_json, version FROM game_state WHERE game_id = ?').bind(gameId).first()
  return { state: JSON.parse(row.state_json), version: row.version }
}

// Turns a freshly seeded game into one paused after hand 3 (dealer seat 2)
// with `openSeats` bot seats removed.
async function pauseGame(gameId, { openSeats = 1, multiplier } = {}) {
  const { state } = await readState(gameId)
  const paused = { ...state, phase: 'paused', handNumber: 3, dealerSeat: 2 }
  await DB.prepare('UPDATE game_state SET state_json = ? WHERE game_id = ?')
    .bind(JSON.stringify(paused), gameId).run()
  await DB.prepare('DELETE FROM hand_actions WHERE game_id = ?').bind(gameId).run()
  await DB.prepare('DELETE FROM hand_players WHERE game_id = ?').bind(gameId).run()
  await DB.prepare('DELETE FROM hands WHERE game_id = ?').bind(gameId).run()
  for (const n of [1, 2, 3]) {
    await DB.prepare('INSERT INTO hands (game_id, hand_number) VALUES (?, ?)').bind(gameId, n).run()
  }
  for (let i = 0; i < openSeats; i++) {
    await DB.prepare('DELETE FROM game_players WHERE game_id = ? AND seat = ?').bind(gameId, 4 - i).run()
  }
  const game = await DB.prepare('SELECT settings_json FROM games WHERE id = ?').bind(gameId).first()
  const settings = JSON.parse(game.settings_json)
  if (multiplier) settings.doubler_multiplier = multiplier
  await DB.prepare("UPDATE games SET status = 'waiting', settings_json = ? WHERE id = ?")
    .bind(JSON.stringify(settings), gameId).run()
}

describe('starting and resuming games', () => {
  test('a fresh game still starts at hand 1, dealer 0', async () => {
    const { gameId } = await seedHumanGame(DB)
    const { state } = await readState(gameId)
    expect(state.handNumber).toBe(1)
    expect(state.dealerSeat).toBe(0)
  })

  test('filling a paused game deals the next hand and keeps the dealer rotation', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await pauseGame(gameId)
    const before = await readState(gameId)

    const res = await callHandler(fillWithBots, DB, gameId, { cookie: humans[0].cookie })
    expect(res.status).toBe(200)

    const game = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
    expect(game.status).toBe('active')
    const after = await readState(gameId)
    expect(after.state.handNumber).toBe(4)
    expect(after.state.dealerSeat).toBe(3)
    expect(after.version).toBe(before.version + 1)
    const hands = await DB.prepare('SELECT COUNT(*) AS n FROM hands WHERE game_id = ? AND hand_number = 4').bind(gameId).first()
    expect(hands.n).toBe(1)
    const hp = await DB.prepare('SELECT COUNT(*) AS n FROM hand_players WHERE game_id = ? AND hand_number = 4').bind(gameId).first()
    expect(hp.n).toBe(5)
  })

  test('a paused doubler restart keeps the doubled multiplier', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await pauseGame(gameId, { multiplier: 4 })
    await callHandler(fillWithBots, DB, gameId, { cookie: humans[0].cookie })
    const { state } = await readState(gameId)
    expect(state.doublerMultiplier).toBe(4)
  })

  test('a human joining the last open seat of a paused game restarts it', async () => {
    const { gameId } = await seedHumanGame(DB)
    await pauseGame(gameId)
    const joiner = await createHuman(DB)
    const res = await callHandler(joinPost, DB, gameId, { cookie: joiner.cookie })
    expect(res.status).toBe(200)
    const game = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
    expect(game.status).toBe('active')
    expect((await readState(gameId)).state.handNumber).toBe(4)
  })

  test('joining a paused game with two open seats does not deal', async () => {
    const { gameId } = await seedHumanGame(DB)
    await pauseGame(gameId, { openSeats: 2 })
    const joiner = await createHuman(DB)
    const res = await callHandler(joinPost, DB, gameId, { cookie: joiner.cookie })
    expect(res.status).toBe(200)
    const game = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
    expect(game.status).toBe('waiting')
    const hands = await DB.prepare('SELECT COUNT(*) AS n FROM hands WHERE game_id = ?').bind(gameId).first()
    expect(hands.n).toBe(3)
  })

  test('joining an active game is refused', async () => {
    const { gameId } = await seedHumanGame(DB)
    const joiner = await createHuman(DB)
    const res = await callHandler(joinPost, DB, gameId, { cookie: joiner.cookie })
    expect(res.status).toBe(400)
    const seats = await DB.prepare('SELECT COUNT(*) AS n FROM game_players WHERE game_id = ?').bind(gameId).first()
    expect(seats.n).toBe(5)
  })

  test('joining touches updated_at', async () => {
    const { gameId } = await seedHumanGame(DB)
    await pauseGame(gameId, { openSeats: 2 })
    await DB.prepare("UPDATE games SET updated_at = datetime('now', '-3 hours') WHERE id = ?").bind(gameId).run()
    const joiner = await createHuman(DB)
    await callHandler(joinPost, DB, gameId, { cookie: joiner.cookie })
    const row = await DB.prepare("SELECT (strftime('%s','now') - strftime('%s', updated_at)) AS age FROM games WHERE id = ?").bind(gameId).first()
    expect(row.age).toBeLessThan(5)
  })
})
