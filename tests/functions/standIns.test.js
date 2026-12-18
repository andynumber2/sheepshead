import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import {
  createTestDb, createHuman, seedHumanGame, callHandler, getGame, driveUntil, post, readState, count,
} from './helpers.js'
import { onRequestPost as joinPost } from '../../functions/api/games/[id]/join.js'
import { onRequest as createPost } from '../../functions/api/games/index.js'
import { getNextActor } from '../../functions/api/_botHelpers.js'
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
    const { state } = await readState(DB, gameId)
    expect(state.log.at(-1)).toMatch(/left\. No players remain, so the game is over and this hand doesn't count\.$/)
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

async function setSeen(gameId, userId, offset) {
  await DB.prepare(`UPDATE game_players SET last_seen_at = datetime('now', ?) WHERE game_id = ? AND user_id = ?`)
    .bind(offset, gameId, userId).run()
}

async function canBeReplaced(gameId, viewerCookie, userId) {
  const data = await getGame(DB, gameId, viewerCookie)
  return data.players.find(p => p.user_id === userId).can_be_replaced
}

async function driveToActor(gameId, humans, target) {
  await driveUntil(DB, gameId, humans, async () => {
    const { state } = await readState(DB, gameId)
    return getNextActor(state) === String(target)
  })
}

describe('presence and replacing', () => {
  test('GET records presence at most every 30 seconds', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setSeen(gameId, humans[1].userId, '-10 seconds')
    const before = (await seatOf(gameId, humans[1].userId)).last_seen_at
    await getGame(DB, gameId, humans[1].cookie)
    expect((await seatOf(gameId, humans[1].userId)).last_seen_at).toBe(before)
    await setSeen(gameId, humans[1].userId, '-40 seconds')
    await getGame(DB, gameId, humans[1].cookie)
    const fresh = await count(
      DB,
      "SELECT COUNT(*) AS n FROM game_players WHERE game_id = ? AND user_id = ? AND last_seen_at > datetime('now', '-5 seconds')",
      gameId, humans[1].userId
    )
    expect(fresh).toBe(1)
  })

  test('an absent human can be replaced; a present one cannot', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setSeen(gameId, humans[1].userId, '-3 minutes')
    const data = await getGame(DB, gameId, humans[0].cookie)
    for (const p of data.players) {
      expect(p.can_be_replaced).toBe(p.user_id === humans[1].userId)
    }
    const bad = await post(DB, gameId, { type: 'replace_with_bot', payload: { user_id: humans[0].userId } }, humans[0].cookie)
    expect(bad.status).toBe(400)
    const ok = await post(DB, gameId, { type: 'replace_with_bot', payload: { user_id: humans[1].userId } }, humans[0].cookie)
    expect(ok.status).toBe(200)
    expect((await seatOf(gameId, humans[1].userId)).stand_in).toBe('replaced')
    const { state } = await readState(DB, gameId)
    expect(state.log.some(line => line.includes('was replaced by a bot.'))).toBe(true)
  })

  test('a human who sits on their turn for 60 seconds can be replaced', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await driveToActor(gameId, humans, humans[1].userId)
    await DB.prepare("UPDATE hand_actions SET created_at = datetime('now', '-61 seconds') WHERE game_id = ? AND hand_number = 1")
      .bind(gameId).run()
    expect(await canBeReplaced(gameId, humans[0].cookie, humans[1].userId)).toBe(true)
  })

  test('a present human is not replaceable before 60 seconds on their turn', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await driveToActor(gameId, humans, humans[1].userId)
    await DB.prepare("UPDATE hand_actions SET created_at = datetime('now', '-30 seconds') WHERE game_id = ? AND hand_number = 1")
      .bind(gameId).run()
    expect(await canBeReplaced(gameId, humans[0].cookie, humans[1].userId)).toBe(false)
    const res = await post(DB, gameId, { type: 'replace_with_bot', payload: { user_id: humans[1].userId } }, humans[0].cookie)
    expect(res.status).toBe(400)
  })

  test('replacing a player keeps the game going while the replacer plays on', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setSeen(gameId, humans[1].userId, '-3 minutes')
    await post(DB, gameId, { type: 'replace_with_bot', payload: { user_id: humans[1].userId } }, humans[0].cookie)
    expect(await status(gameId)).toBe('active')
    await post(DB, gameId, { type: 'leave_now' }, humans[0].cookie)
    expect(await status(gameId)).toBe('complete')
  })

  test('a replaced player takes the seat back and the game does not pause', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setSeen(gameId, humans[1].userId, '-3 minutes')
    await post(DB, gameId, { type: 'replace_with_bot', payload: { user_id: humans[1].userId } }, humans[0].cookie)
    const res = await post(DB, gameId, { type: 'take_seat_back' }, humans[1].cookie)
    expect(res.status).toBe(200)
    expect((await seatOf(gameId, humans[1].userId)).stand_in).toBeNull()
    const { state } = await readState(DB, gameId)
    expect(state.log[state.log.length - 1].endsWith('is back.')).toBe(true)
    await driveUntil(DB, gameId, humans, async () =>
      (await count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ? AND hand_number = 1 AND completed_at IS NOT NULL', gameId)) === 1)
    expect(await status(gameId)).toBe('active')
    expect(await seatOf(gameId, humans[1].userId)).not.toBeNull()
  })

  test('a player who left now cannot take the seat back', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)
    const res = await post(DB, gameId, { type: 'take_seat_back' }, humans[1].cookie)
    expect(res.status).toBe(400)
  })

  test('a replaced player who joined another game cannot take the seat back', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setSeen(gameId, humans[1].userId, '-3 minutes')
    await post(DB, gameId, { type: 'replace_with_bot', payload: { user_id: humans[1].userId } }, humans[0].cookie)
    const other = await createHuman(DB)
    await callHandler(createPost, DB, gameId, { body: { name: 'second game' }, cookie: other.cookie })
    const secondGame = await DB.prepare("SELECT id FROM games WHERE status = 'waiting'").first()
    const joined = await callHandler(joinPost, DB, secondGame.id, { cookie: humans[1].cookie })
    expect(joined.status).toBe(200)
    const res = await post(DB, gameId, { type: 'take_seat_back' }, humans[1].cookie)
    expect(res.status).toBe(409)
  })

  test('taking the seat back restarts the idle clock on your turn', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await driveToActor(gameId, humans, humans[1].userId)
    await DB.prepare("UPDATE hand_actions SET created_at = datetime('now', '-61 seconds') WHERE game_id = ? AND hand_number = 1")
      .bind(gameId).run()
    await DB.prepare("UPDATE game_players SET stand_in = 'replaced' WHERE game_id = ? AND user_id = ?")
      .bind(gameId, humans[1].userId).run()
    const res = await post(DB, gameId, { type: 'take_seat_back' }, humans[1].cookie)
    expect(res.status).toBe(200)
    expect(await canBeReplaced(gameId, humans[0].cookie, humans[1].userId)).toBe(false)
  })

  test('the lobby list does not count a stand-in seat as membership', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)
    const res = await callHandler(createPost, DB, gameId, { method: 'GET', cookie: humans[1].cookie })
    const list = await res.json()
    expect(list.find(g => g.id === gameId).is_member).toBe(false)
    const other = await callHandler(createPost, DB, gameId, { method: 'GET', cookie: humans[0].cookie })
    expect((await other.json()).find(g => g.id === gameId).is_member).toBe(true)
  })

  test('a replaced admin taking the seat back does not get the role back', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setSeen(gameId, humans[0].userId, '-3 minutes')
    await post(DB, gameId, { type: 'replace_with_bot', payload: { user_id: humans[0].userId } }, humans[1].cookie)
    const game = await DB.prepare('SELECT admin_user_id FROM games WHERE id = ?').bind(gameId).first()
    expect(game.admin_user_id).toBe(humans[1].userId)
    const res = await post(DB, gameId, { type: 'take_seat_back' }, humans[0].cookie)
    expect(res.status).toBe(200)
    const after = await DB.prepare('SELECT admin_user_id FROM games WHERE id = ?').bind(gameId).first()
    expect(after.admin_user_id).toBe(humans[1].userId)
  })
})
