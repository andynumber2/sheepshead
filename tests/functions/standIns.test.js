import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import {
  createTestDb, createHuman, seedHumanGame, callHandler, getGame, driveUntil, post, readState, count,
} from './helpers.js'
import { onRequestPost as joinPost } from '../../functions/api/games/[id]/join.js'
import { onRequest as createPost } from '../../functions/api/games/index.js'
import { finishHand } from '../../functions/api/_botHelpers.js'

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

async function seatOf(gameId, userId) {
  return DB.prepare('SELECT * FROM game_players WHERE game_id = ? AND user_id = ?').bind(gameId, userId).first()
}

async function status(gameId) {
  return (await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()).status
}

async function driveHandOneToEnd(gameId, humans) {
  await driveUntil(DB, gameId, humans, async () => (await status(gameId)) !== 'active')
}

describe('leave now', () => {
  test('a bot finishes the hand and the leaver gets its score', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const res = await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)
    expect(res.status).toBe(200)
    const { state } = await readState(DB, gameId)
    expect(state.log.some(line => line.includes('left. A bot will finish the hand.'))).toBe(true)
    expect((await seatOf(gameId, humans[1].userId)).stand_in).toBe('left')
    const game = await DB.prepare('SELECT admin_user_id FROM games WHERE id = ?').bind(gameId).first()
    expect(game.admin_user_id).toBe(humans[0].userId)

    await driveHandOneToEnd(gameId, humans)

    expect(await count(DB, 'SELECT COUNT(*) AS n FROM score_events WHERE game_id = ? AND hand_number = 1 AND user_id = ?', gameId, humans[1].userId)).toBe(1)
    expect(await seatOf(gameId, humans[1].userId)).toBeNull()
    expect(await status(gameId)).toBe('waiting')
  })

  test('a stand-in seat cannot act for itself', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)
    const res = await post(DB, gameId, { type: 'leave_after_hand', payload: { on: true } }, humans[1].cookie)
    expect(res.status).toBe(403)
  })

  test('the leaver can rejoin the paused game from the waiting screen', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)
    await driveHandOneToEnd(gameId, humans)
    expect(await status(gameId)).toBe('waiting')
    const res = await callHandler(joinPost, DB, gameId, { cookie: humans[1].cookie })
    expect(res.status).toBe(200)
    expect(await seatOf(gameId, humans[1].userId)).not.toBeNull()
  })

  test('the leaver can join another game right away', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)
    const other = await createHuman(DB)
    const created = await callHandler(createPost, DB, gameId, { body: { name: 'second game' }, cookie: other.cookie })
    expect(created.status).toBeLessThan(300)
    const secondGame = await DB.prepare("SELECT id FROM games WHERE status = 'waiting'").first()
    const res = await callHandler(joinPost, DB, secondGame.id, { cookie: humans[1].cookie })
    expect(res.status).toBe(200)
  })

  test('creating a game is allowed while a stand-in seat is held', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)
    const res = await callHandler(createPost, DB, gameId, { body: { name: 'mine' }, cookie: humans[1].cookie })
    expect(res.status).toBeLessThan(300)
  })

  test('the last playing human leaving now ends the game at once', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1 })
    const res = await post(DB, gameId, { type: 'leave_now' }, humans[0].cookie)
    expect(res.status).toBe(200)
    expect(await status(gameId)).toBe('complete')
    const hand = await DB.prepare('SELECT completed_at FROM hands WHERE game_id = ? AND hand_number = 1').bind(gameId).first()
    expect(hand.completed_at).toBeNull()
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM score_events WHERE game_id = ?', gameId)).toBe(0)
  })

  test('admin leaving now hands the role over immediately', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await post(DB, gameId, { type: 'leave_now' }, humans[0].cookie)
    const game = await DB.prepare('SELECT admin_user_id FROM games WHERE id = ?').bind(gameId).first()
    expect(game.admin_user_id).toBe(humans[1].userId)
  })

  test('a seat override is honored when the hand ends inside the same request', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const { state } = await readState(DB, gameId)
    const scoring = {
      ...state, phase: 'scoring', isLeaster: false, picker: String(humans[0].userId),
      partner: null, scores: Object.fromEntries(Object.keys(state.hands).map(id => [id, 0])),
    }
    const statements = []
    await finishHand(DB, gameId, scoring, statements, new Map([[String(humans[1].userId), { stand_in: 'left' }]]))
    await DB.batch(statements)
    expect(await seatOf(gameId, humans[1].userId)).toBeNull()
    expect(await status(gameId)).toBe('waiting')
  })
})
