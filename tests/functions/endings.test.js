import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import {
  createTestDb, createHuman, seedHumanGame, callHandler, getGame, driveUntil, post, pauseAfterStateRead, count,
} from './helpers.js'
import { onRequestPost as endPost } from '../../functions/api/games/[id]/end.js'
import { onRequestPost as fillWithBots } from '../../functions/api/games/[id]/fill-with-bots.js'
import { onRequest as lobby } from '../../functions/api/games/index.js'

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

async function status(gameId) {
  return (await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()).status
}

describe('ending a game', () => {
  test('the game admin ends a game mid-hand; the hand writes no scores', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const res = await callHandler(endPost, DB, gameId, { cookie: humans[0].cookie })
    expect(res.status).toBe(200)
    expect(await status(gameId)).toBe('complete')
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM score_events WHERE game_id = ? AND hand_number = 1', gameId)).toBe(0)
    const play = await post(DB, gameId, { type: 'bot_play' }, humans[0].cookie)
    expect(play.status).toBe(400)
    expect(await play.text()).toContain('Game is not active.')
  })

  test('a site admin who is not seated can end any game; others cannot', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const denied = await callHandler(endPost, DB, gameId, { cookie: humans[1].cookie })
    expect(denied.status).toBe(403)
    const siteAdmin = await createHuman(DB)
    await DB.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').bind(siteAdmin.userId).run()
    const ok = await callHandler(endPost, DB, gameId, { cookie: siteAdmin.cookie })
    expect(ok.status).toBe(200)
    expect(await status(gameId)).toBe('complete')
    const again = await callHandler(endPost, DB, gameId, { cookie: siteAdmin.cookie })
    expect(again.status).toBe(400)
  })

  test('an action in flight when the game ends does not write', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const before = await count(DB, "SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ? AND type = 'play_card'", gameId)
    const paused = pauseAfterStateRead(DB)
    const inFlight = post(paused.DB, gameId, { type: 'bot_play' }, humans[0].cookie)
    await paused.reached
    const ended = await callHandler(endPost, DB, gameId, { cookie: humans[0].cookie })
    expect(ended.status).toBe(200)
    paused.release()
    const res = await inFlight
    expect(res.status).not.toBe(200)
    const after = await count(DB, "SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ? AND type = 'play_card'", gameId)
    expect(after).toBe(before)
  })
})

describe('stale games', () => {
  test('a game idle for 2 hours ends on the next lobby load', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await DB.prepare("UPDATE games SET updated_at = datetime('now', '-3 hours') WHERE id = ?").bind(gameId).run()
    const res = await callHandler(lobby, DB, gameId, { method: 'GET', cookie: humans[0].cookie })
    const list = await res.json()
    expect(await status(gameId)).toBe('complete')
    expect(list.find(g => g.id === gameId)).toBeUndefined()
  })

  test('polling does not keep a game alive', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await DB.prepare("UPDATE games SET updated_at = datetime('now', '-3 hours') WHERE id = ?").bind(gameId).run()
    const view = await getGame(DB, gameId, humans[0].cookie)
    expect(view.status).toBe('complete')
  })
})

describe('Game Over list', () => {
  test('lists everyone who played, including people who left', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const leave = await post(DB, gameId, { type: 'leave_after_hand', payload: { on: true } }, humans[1].cookie)
    expect(leave.status).toBe(200)
    await driveUntil(DB, gameId, humans, async () => (await status(gameId)) === 'waiting')
    expect(await status(gameId)).toBe('waiting')
    const fill = await callHandler(fillWithBots, DB, gameId, { cookie: humans[0].cookie })
    expect(fill.status).toBe(200)
    const ended = await callHandler(endPost, DB, gameId, { cookie: humans[0].cookie })
    expect(ended.status).toBe(200)

    const view = await getGame(DB, gameId, humans[0].cookie)
    expect(view.status).toBe('complete')
    const left = view.players.find(p => p.user_id === humans[1].userId)
    expect(left).toBeDefined()
    expect(left.seat).toBeNull()
    const delta = await DB.prepare(
      'SELECT COALESCE(SUM(delta), 0) AS n FROM score_events WHERE game_id = ? AND hand_number = 1 AND user_id = ?'
    ).bind(gameId, humans[1].userId).first()
    expect(left.score).toBe(delta.n)
  })
})
