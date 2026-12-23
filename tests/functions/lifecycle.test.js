import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  createTestDb, createHuman, seedHumanGame, callHandler, getGame, post, count, driveUntil, pauseAfterStateRead,
} from './helpers.js'
import { playerMarker, pass } from '../../shared/gameEngine.js'
import { getNextActor } from '../../functions/api/_botHelpers.js'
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

describe('leaving after this hand', () => {
  const handsDone = gameId => count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ? AND completed_at IS NOT NULL', gameId)
  const setLeave = (gameId, human, on, extra = {}) =>
    post(DB, gameId, { type: 'leave_after_hand', payload: { on, ...extra } }, human.cookie)
  const status = async gameId => (await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()).status
  const seatRow = (gameId, userId) =>
    DB.prepare('SELECT * FROM game_players WHERE game_id = ? AND user_id = ?').bind(gameId, userId).first()

  test('toggling on then off adds two log lines and changes nothing at hand end', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setLeave(gameId, humans[1], true)
    await setLeave(gameId, humans[1], false)
    const { state } = await readState(gameId)
    expect(state.log.slice(-2)).toEqual([
      `${playerMarker(humans[1].userId)} will leave the game after this hand.`,
      `${playerMarker(humans[1].userId)} will stay in the game.`,
    ])
    await driveUntil(DB, gameId, humans, async () => (await handsDone(gameId)) >= 1)
    expect(await status(gameId)).toBe('active')
  })

  test('setting the value it already has is a no-op with no log line', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const before = (await readState(gameId)).state.log.length
    const res = await setLeave(gameId, humans[1], false)
    expect(res.status).toBe(200)
    expect((await readState(gameId)).state.log.length).toBe(before)
  })

  test('a human set to leave is removed at hand end and the game pauses', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setLeave(gameId, humans[1], true)
    await driveUntil(DB, gameId, humans, async () => (await handsDone(gameId)) >= 1)
    expect(await status(gameId)).toBe('waiting')
    expect(await seatRow(gameId, humans[1].userId)).toBeNull()
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM game_players WHERE game_id = ?', gameId)).toBe(4)
    const { state } = await readState(gameId)
    expect(state.phase).toBe('paused')
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM score_events WHERE game_id = ? AND user_id = ? AND hand_number = 1', gameId, humans[1].userId)).toBe(1)
  })

  test('the game reports its last completed hand, to seated players and to the one who left', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const lastHand = async human => (await getGame(DB, gameId, human.cookie)).last_hand_number
    expect(await lastHand(humans[0])).toBeNull()
    await setLeave(gameId, humans[1], true)
    await driveUntil(DB, gameId, humans, async () => (await handsDone(gameId)) >= 1)
    expect(await lastHand(humans[0])).toBe(1)
    expect(await lastHand(humans[1])).toBe(1)
  })

  test('the admin set to leave hands the role to the other human at hand end', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await setLeave(gameId, humans[0], true)
    await driveUntil(DB, gameId, humans, async () => (await handsDone(gameId)) >= 1)
    const game = await DB.prepare('SELECT admin_user_id FROM games WHERE id = ?').bind(gameId).first()
    expect(game.admin_user_id).toBe(humans[1].userId)
  })

  test('the last human set to leave ends the game at hand end', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1 })
    await setLeave(gameId, humans[0], true)
    await driveUntil(DB, gameId, humans, async () => (await handsDone(gameId)) >= 1)
    expect(await status(gameId)).toBe('complete')
  })

  test('the admin can set a bot to leave; others cannot', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const bot = await DB.prepare(
      'SELECT gp.user_id FROM game_players gp JOIN users u ON u.id = gp.user_id WHERE gp.game_id = ? AND u.is_bot = 1 LIMIT 1'
    ).bind(gameId).first()
    const denied = await setLeave(gameId, humans[1], true, { user_id: bot.user_id })
    expect(denied.status).toBe(403)
    const allowed = await setLeave(gameId, humans[0], true, { user_id: bot.user_id })
    expect(allowed.status).toBe(200)
    await driveUntil(DB, gameId, humans, async () => (await handsDone(gameId)) >= 1)
    expect(await status(gameId)).toBe('waiting')
    expect(await seatRow(gameId, bot.user_id)).toBeNull()
  })

  test('a doubler redeal pauses the game and keeps the doubled stake', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { noPickVariant: 'doublers' })
    // humans[0] is the dealer (seat 0) and picks last; the four before them pass.
    let { state } = await readState(gameId)
    for (let i = 0; i < 4; i++) state = pass(state, state.pickOrder[state.pickIndex])
    await DB.prepare('UPDATE game_state SET state_json = ? WHERE game_id = ?')
      .bind(JSON.stringify(state), gameId).run()
    expect(getNextActor(state)).toBe(String(humans[0].userId))

    await setLeave(gameId, humans[1], true)
    const res = await post(DB, gameId, { type: 'pass' }, humans[0].cookie)
    expect(res.status).toBe(200)

    const hand = await DB.prepare('SELECT variant FROM hands WHERE game_id = ? AND hand_number = 1').bind(gameId).first()
    expect(hand.variant).toBe('no_pick')
    expect(await status(gameId)).toBe('waiting')
    const game = await DB.prepare('SELECT settings_json FROM games WHERE id = ?').bind(gameId).first()
    expect(JSON.parse(game.settings_json).doubler_multiplier).toBe(2)
    expect(await seatRow(gameId, humans[1].userId)).toBeNull()
    expect((await readState(gameId)).state.phase).toBe('paused')

    const fill = await callHandler(fillWithBots, DB, gameId, { cookie: humans[0].cookie })
    expect(fill.status).toBe(200)
    const after = (await readState(gameId)).state
    expect(after.doublerMultiplier).toBe(2)
    expect(after.handNumber).toBe(2)
  })

  // Small seeded generator so the deals below are the same on every run.
  function seededRandom(seed) {
    let a = seed >>> 0
    return () => {
      a = (a + 0x6D2B79F5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  // Plays hand 1 until one card remains and that card belongs to a bot. Deals
  // are seeded, so every run tries the same seeds in the same order and takes
  // the same time; an unseeded search needed a variable number of full hands
  // and sometimes passed the 5 second test timeout on slower CI machines.
  // FIRST_SEED is the first seed that gives a usable deal, so one hand is
  // played. If engine changes move it, the loop still finds a later seed.
  const FIRST_SEED = 2
  async function seedOneCardLeft() {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + 25; seed++) {
      const random = vi.spyOn(Math, 'random').mockImplementation(seededRandom(seed))
      let game
      try {
        game = await seedHumanGame(DB)
      } finally {
        random.mockRestore()
      }
      const playsDone = () => count(
        DB, "SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ? AND hand_number = 1 AND type = 'play_card'", game.gameId
      )
      let usable = false
      try {
        await driveUntil(DB, game.gameId, game.humans, async () => (await playsDone()) >= 29)
        const { state } = await readState(game.gameId)
        usable = !game.humans.some(h => String(h.userId) === getNextActor(state))
      } catch (e) {
        if (!/no legal cards to play/.test(e.message)) throw e
      }
      if (usable) return game
      await DB.prepare("UPDATE games SET status = 'complete' WHERE id = ?").bind(game.gameId).run()
    }
    throw new Error('seedOneCardLeft: no usable deal found')
  }

  test('toggle commits first, then the hand-ending card: player removed at this hand end', async () => {
    const { gameId, humans } = await seedOneCardLeft()
    const paused = pauseAfterStateRead(DB)
    const lastCard = post(paused.DB, gameId, { type: 'bot_play' }, humans[0].cookie)
    await paused.reached
    const toggle = await setLeave(gameId, humans[1], true)
    paused.release()
    const card = await lastCard
    expect(toggle.status).toBe(200)
    expect(card.status).toBe(200)
    expect(await seatRow(gameId, humans[1].userId)).toBeNull()
    expect(await status(gameId)).toBe('waiting')
  })

  test('hand-ending card commits first, then the toggle: applied to the next hand, not dropped', async () => {
    const { gameId, humans } = await seedOneCardLeft()
    const paused = pauseAfterStateRead(DB)
    const pendingToggle = post(paused.DB, gameId, { type: 'leave_after_hand', payload: { on: true } }, humans[1].cookie)
    await paused.reached
    const card = await post(DB, gameId, { type: 'bot_play' }, humans[0].cookie)
    paused.release()
    const toggled = await pendingToggle
    expect(card.status).toBe(200)
    expect(toggled.status).toBe(200)
    expect(await status(gameId)).toBe('active')
    const { state } = await readState(gameId)
    expect(state.handNumber).toBe(2)
    expect((await seatRow(gameId, humans[1].userId)).leave_after_hand).toBe(1)
    expect(state.log).toContain(`${playerMarker(humans[1].userId)} will leave the game after this hand.`)
  })
})
