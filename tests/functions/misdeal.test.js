import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import {
  createTestDb, seedHumanGame, getGame, readState, post, callHandler, count, createHuman,
  pauseAfterStateRead, rigDeals, MISDEAL_DEAL, PLAIN_DEAL,
} from './helpers.js'
import { onRequestPost as fillWithBots } from '../../functions/api/games/[id]/fill-with-bots.js'
import { onRequestPatch as settingsPatch } from '../../functions/api/games/[id]/settings.js'
import { dealNextHand, getNextActor } from '../../functions/api/_botHelpers.js'
import { MISDEAL_WAIT_MS } from '../../functions/api/_deal.js'
import { playerMarker } from '../../shared/gameEngine.js'
import { onRequestGet as digestGet } from '../../functions/api/recap/[gameId]/[handNumber].js'

let DB
let dispose
let spy = null

beforeEach(async () => {
  const db = await createTestDb()
  DB = db.DB
  dispose = db.dispose
})

afterEach(async () => {
  if (spy) spy.mockRestore()
  spy = null
  await dispose()
})

async function seatUser(gameId, seat) {
  const row = await DB.prepare('SELECT user_id FROM game_players WHERE game_id = ? AND seat = ?')
    .bind(gameId, seat).first()
  return String(row.user_id)
}

describe('misdeal on the first deal', () => {
  test('stops the hand before any bot acts and records the wait and the log line', async () => {
    spy = rigDeals(MISDEAL_DEAL)
    const before = Date.now()
    const { gameId } = await seedHumanGame(DB, { humans: 1, settings: { misdeal: true } })
    const after = Date.now()

    const { state } = await readState(DB, gameId)
    const misdealt = await seatUser(gameId, 1)
    expect(state.phase).toBe('misdeal')
    expect(state.misdeal.userId).toBe(misdealt)
    expect(state.misdeal.redealAt).toBeGreaterThanOrEqual(before + MISDEAL_WAIT_MS)
    expect(state.misdeal.redealAt).toBeLessThanOrEqual(after + MISDEAL_WAIT_MS)
    expect(state.log).toContain(`Misdeal: ${playerMarker(misdealt)} has no face, no ace, no trump, no points.`)
    expect(getNextActor(state)).toBeNull()

    const { results } = await DB.prepare('SELECT type FROM hand_actions WHERE game_id = ?').bind(gameId).all()
    expect(results.map(r => r.type)).toEqual(['deal'])
  })

  test('GET shows every hand and a countdown, and never the redeal time', async () => {
    spy = rigDeals(MISDEAL_DEAL)
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1, settings: { misdeal: true } })

    const game = await getGame(DB, gameId, humans[0].cookie)
    const shown = Object.values(game.state.hands).flat()
    expect(shown).toHaveLength(30)
    expect(shown.every(card => !card.hidden)).toBe(true)
    expect(game.state.blind.map(card => card.id)).toEqual(MISDEAL_DEAL.blind)
    expect(game.state.misdeal.userId).toBe(await seatUser(gameId, 1))
    expect(game.state.misdeal.secondsLeft).toBeGreaterThanOrEqual(1)
    expect(game.state.misdeal.secondsLeft).toBeLessThanOrEqual(10)
    expect(game.state.misdeal).not.toHaveProperty('redealAt')
  })

  test('the raw test-mode admin state gets the countdown too', async () => {
    spy = rigDeals(MISDEAL_DEAL)
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1, settings: { misdeal: true, is_test_mode: true } })
    await DB.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').bind(humans[0].userId).run()

    const game = await getGame(DB, gameId, humans[0].cookie)
    expect(game.state.misdeal.secondsLeft).toBeGreaterThanOrEqual(1)
    expect(game.state.misdeal.secondsLeft).toBeLessThanOrEqual(10)
    expect(game.state.misdeal).not.toHaveProperty('redealAt')
    const { state } = await readState(DB, gameId)
    expect(state.misdeal).toHaveProperty('redealAt')
  })

  test('with the option off, the same deal goes to picking', async () => {
    spy = rigDeals(MISDEAL_DEAL)
    const { gameId } = await seedHumanGame(DB, { humans: 1, settings: { misdeal: false } })
    const { state } = await readState(DB, gameId)
    expect(state.phase).not.toBe('misdeal')
    expect(state.misdeal).toBeNull()
  })

  test('with the key missing from stored settings, it is a misdeal', async () => {
    spy = rigDeals(MISDEAL_DEAL)
    // JSON.stringify drops an undefined value, so the stored settings have no misdeal key.
    const { gameId } = await seedHumanGame(DB, { humans: 1, settings: { misdeal: undefined } })
    const row = await DB.prepare('SELECT settings_json FROM games WHERE id = ?').bind(gameId).first()
    expect(JSON.parse(row.settings_json)).not.toHaveProperty('misdeal')

    const { state } = await readState(DB, gameId)
    expect(state.phase).toBe('misdeal')
  })
})

describe('misdeal on a later deal', () => {
  test('dealNextHand stops the next hand on a misdeal', async () => {
    spy = rigDeals(PLAIN_DEAL)
    const { gameId } = await seedHumanGame(DB, { humans: 1, settings: { misdeal: true } })
    const { state: prevState } = await readState(DB, gameId)
    spy.mockRestore()

    spy = rigDeals(MISDEAL_DEAL)
    const before = Date.now()
    const next = await dealNextHand(DB, gameId, prevState, { multiplier: 2 }, [])
    const misdealt = await seatUser(gameId, 1)
    expect(next.phase).toBe('misdeal')
    expect(next.handNumber).toBe(prevState.handNumber + 1)
    expect(next.doublerMultiplier).toBe(2)
    expect(next.misdeal.userId).toBe(misdealt)
    expect(next.misdeal.redealAt).toBeGreaterThanOrEqual(before + MISDEAL_WAIT_MS)
    expect(next.log.slice(0, prevState.log.length)).toEqual(prevState.log)
    expect(next.log.at(-1)).toBe(`Misdeal: ${playerMarker(misdealt)} has no face, no ace, no trump, no points.`)
  })
})

describe('Brent rule setting', () => {
  test('brent_rule false in the settings reaches the state', async () => {
    spy = rigDeals(PLAIN_DEAL)
    const { gameId } = await seedHumanGame(DB, { humans: 1, settings: { brent_rule: false } })
    const { state } = await readState(DB, gameId)
    expect(state.brent_rule).toBe(false)
  })

  test('a missing brent_rule key reaches the state as true', async () => {
    spy = rigDeals(PLAIN_DEAL)
    const { gameId } = await seedHumanGame(DB, { humans: 1 })
    const { state } = await readState(DB, gameId)
    expect(state.brent_rule).toBe(true)
  })
})

test('a plain deal with the option on goes to picking', async () => {
  spy = rigDeals(PLAIN_DEAL)
  const { gameId } = await seedHumanGame(DB, { humans: 1, settings: { misdeal: true } })
  const { state } = await readState(DB, gameId)
  expect(state.phase).not.toBe('misdeal')
  expect(state.misdeal).toBeNull()
})

// ─── Redeal ───────────────────────────────────────────────────────────────────

async function editState(gameId, change) {
  const { state } = await readState(DB, gameId)
  change(state)
  await DB.prepare('UPDATE game_state SET state_json = ? WHERE game_id = ?')
    .bind(JSON.stringify(state), gameId).run()
}

// Moves the clock past the misdeal wait by moving the stored redeal time back.
async function endWait(gameId) {
  await editState(gameId, state => { state.misdeal.redealAt = Date.now() - 1 })
}

// A game whose hand 1 is a misdeal with the wait already over. Later deals are plain.
async function seedMisdeal({ humans = 2, settings = {}, waitOver = true, nextDeal = PLAIN_DEAL } = {}) {
  spy = rigDeals(MISDEAL_DEAL)
  const seeded = await seedHumanGame(DB, { humans, settings: { misdeal: true, ...settings } })
  spy.mockRestore()
  spy = rigDeals(nextDeal)
  if (waitOver) await endWait(seeded.gameId)
  return seeded
}

function redeal(gameId, cookie, handNumber = 1, db = DB) {
  return post(db, gameId, { type: 'redeal', payload: { hand_number: handNumber } }, cookie)
}

async function handCount(gameId) {
  return count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ?', gameId)
}

describe('redeal', () => {
  test('before the wait is over it is rejected and nothing changes', async () => {
    const { gameId, humans } = await seedMisdeal({ waitOver: false })
    const before = await readState(DB, gameId)
    const res = await redeal(gameId, humans[1].cookie)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/^You can deal again in \d+ seconds\.$/)
    expect(await readState(DB, gameId)).toEqual(before)
    expect(await handCount(gameId)).toBe(1)
  })

  test('with under a second left the message says 1 second', async () => {
    const { gameId, humans } = await seedMisdeal({ waitOver: false })
    await editState(gameId, state => { state.misdeal.redealAt = Date.now() + 500 })
    const res = await redeal(gameId, humans[0].cookie)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('You can deal again in 1 second.')
  })

  test('after the wait any seated human deals hand 2 with the same dealer', async () => {
    // One human at seat 0, the dealer, so the four bots pick first.
    const { gameId, humans } = await seedMisdeal({ humans: 1 })
    const res = await redeal(gameId, humans[0].cookie)
    expect(res.status).toBe(200)

    const { state } = await readState(DB, gameId)
    expect(state.handNumber).toBe(2)
    expect(state.dealerSeat).toBe(0)
    expect(state.phase).not.toBe('misdeal')
    expect(state.misdeal).toBeNull()
    expect(state.log).toContain('--- Hand 1 complete ---')
    const hand1 = await DB.prepare('SELECT variant, completed_at FROM hands WHERE game_id = ? AND hand_number = 1')
      .bind(gameId).first()
    expect(hand1.variant).toBe('misdeal')
    expect(hand1.completed_at).not.toBeNull()
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM score_events WHERE game_id = ?', gameId)).toBe(0)
    expect(await count(DB, "SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ? AND type = 'redeal'", gameId)).toBe(0)

    // The bots act as on any new hand: they stop at the human, or before a
    // bot leads trick 1 (the crack window, which bot_play ends).
    const waitsForHuman = getNextActor(state) === String(humans[0].userId)
    const waitsForTrick1Lead = state.phase === 'playing' && state.tricks.length === 0 && state.currentTrick.length === 0
    expect(waitsForHuman || waitsForTrick1Lead).toBe(true)
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ? AND hand_number = 2 AND user_id IS NOT NULL', gameId))
      .toBeGreaterThan(0)
  })

  test('the doubler multiplier carries over to the state and the settings', async () => {
    const { gameId, humans } = await seedMisdeal()
    await editState(gameId, state => { state.doublerMultiplier = 4 })
    expect((await redeal(gameId, humans[0].cookie)).status).toBe(200)
    const { state } = await readState(DB, gameId)
    expect(state.doublerMultiplier).toBe(4)
    const row = await DB.prepare('SELECT settings_json FROM games WHERE id = ?').bind(gameId).first()
    expect(JSON.parse(row.settings_json).doubler_multiplier).toBe(4)
  })

  test('two presses at once deal one hand, and a later press changes nothing', async () => {
    const { gameId, humans } = await seedMisdeal()
    const paused = pauseAfterStateRead(DB)
    const pending = redeal(gameId, humans[1].cookie, 1, paused.DB)
    await paused.reached
    const first = await redeal(gameId, humans[0].cookie)
    paused.release()
    const second = await pending
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(await handCount(gameId)).toBe(2)

    const before = await readState(DB, gameId)
    const late = await redeal(gameId, humans[0].cookie)
    expect(late.status).toBe(200)
    expect(await readState(DB, gameId)).toEqual(before)
    expect(await handCount(gameId)).toBe(2)
  })

  test('a redeal that is also a misdeal has its own wait', async () => {
    const { gameId, humans } = await seedMisdeal({ nextDeal: MISDEAL_DEAL })
    expect((await redeal(gameId, humans[0].cookie)).status).toBe(200)
    const after = await readState(DB, gameId)
    expect(after.state.phase).toBe('misdeal')
    expect(after.state.handNumber).toBe(2)
    expect(after.state.misdeal.redealAt).toBeGreaterThan(Date.now())

    expect((await redeal(gameId, humans[0].cookie, 1)).status).toBe(200)
    expect(await readState(DB, gameId)).toEqual(after)
    expect((await redeal(gameId, humans[0].cookie, 2)).status).toBe(400)
    expect(await handCount(gameId)).toBe(2)
  })

  test('a hand_number that is not an integer is rejected', async () => {
    const { gameId, humans } = await seedMisdeal()
    for (const handNumber of ['1', 1.5, null]) {
      expect((await redeal(gameId, humans[0].cookie, handNumber)).status).toBe(400)
    }
    expect((await post(DB, gameId, { type: 'redeal' }, humans[0].cookie)).status).toBe(400)
    expect(await handCount(gameId)).toBe(1)
  })

  test('a spectator and a stood-in player cannot redeal', async () => {
    const { gameId, humans } = await seedMisdeal()
    const spectator = await createHuman(DB)
    expect((await redeal(gameId, spectator.cookie)).status).toBe(403)

    expect((await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)).status).toBe(200)
    expect((await redeal(gameId, humans[1].cookie)).status).toBe(403)
    expect(await handCount(gameId)).toBe(1)
  })

  test('a seat set to leave is removed and the game resumes with the same dealer and multiplier', async () => {
    const { gameId, humans } = await seedMisdeal()
    await editState(gameId, state => { state.doublerMultiplier = 4 })
    const leaving = { type: 'leave_after_hand', payload: { on: true } }
    expect((await post(DB, gameId, leaving, humans[1].cookie)).status).toBe(200)

    expect((await redeal(gameId, humans[0].cookie)).status).toBe(200)
    const paused = (await readState(DB, gameId)).state
    expect(paused.phase).toBe('paused')
    expect(paused.nextDealerSeat).toBe(0)
    expect(paused.misdeal).toBeNull()
    const game = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
    expect(game.status).toBe('waiting')
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM game_players WHERE game_id = ? AND user_id = ?', gameId, humans[1].userId)).toBe(0)

    // The removed player's press, arriving late, does nothing.
    expect((await redeal(gameId, humans[1].cookie)).status).toBe(200)

    const filled = await callHandler(fillWithBots, DB, gameId, { cookie: humans[0].cookie })
    expect(filled.status).toBe(200)
    const { state } = await readState(DB, gameId)
    expect(state.handNumber).toBe(2)
    expect(state.dealerSeat).toBe(0)
    expect(state.doublerMultiplier).toBe(4)
  })

  test('leave_now during a misdeal keeps the phase; the last human leaving ends the game', async () => {
    const { gameId, humans } = await seedMisdeal()
    expect((await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)).status).toBe(200)
    expect((await readState(DB, gameId)).state.phase).toBe('misdeal')

    expect((await post(DB, gameId, { type: 'leave_now' }, humans[0].cookie)).status).toBe(200)
    const game = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
    expect(game.status).toBe('complete')
    expect((await redeal(gameId, humans[0].cookie)).status).toBe(200)
    expect(await handCount(gameId)).toBe(1)
  })

  test('an absent player can be replaced during a misdeal', async () => {
    const { gameId, humans } = await seedMisdeal()
    await DB.prepare("UPDATE game_players SET last_seen_at = datetime('now', '-5 minutes') WHERE game_id = ? AND user_id = ?")
      .bind(gameId, humans[1].userId).run()
    const res = await post(DB, gameId, { type: 'replace_with_bot', payload: { user_id: humans[1].userId } }, humans[0].cookie)
    expect(res.status).toBe(200)
    const row = await DB.prepare('SELECT stand_in FROM game_players WHERE game_id = ? AND user_id = ?')
      .bind(gameId, humans[1].userId).first()
    expect(row.stand_in).toBe('replaced')
    expect((await readState(DB, gameId)).state.phase).toBe('misdeal')
  })

  test('turning the option off during a misdeal applies to the redeal', async () => {
    const { gameId, humans } = await seedMisdeal({ nextDeal: MISDEAL_DEAL })
    const patched = await callHandler(settingsPatch, DB, gameId, {
      method: 'PATCH', body: { misdeal: false }, cookie: humans[0].cookie,
    })
    expect(patched.status).toBe(200)
    expect((await redeal(gameId, humans[0].cookie)).status).toBe(200)
    const { state } = await readState(DB, gameId)
    expect(state.handNumber).toBe(2)
    expect(state.phase).not.toBe('misdeal')
  })

  test('both rewind actions are rejected during a misdeal in a test-mode game', async () => {
    const { gameId, humans } = await seedMisdeal({ settings: { is_test_mode: true } })
    await DB.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').bind(humans[0].userId).run()
    for (const type of ['rewind_play', 'rewind_trick']) {
      const res = await post(DB, gameId, { type }, humans[0].cookie)
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe('There is nothing to rewind during a misdeal.')
    }
    expect((await readState(DB, gameId)).state.phase).toBe('misdeal')
  })
})

describe('recap of a misdealt hand', () => {
  test('is hidden during the misdeal and shows the dealt hands after the redeal', async () => {
    const { gameId, humans } = await seedMisdeal()
    const { state } = await readState(DB, gameId)
    const misdealtUserId = state.misdeal.userId
    const getRecap = () => digestGet({
      request: new Request('http://test/recap', { headers: { Cookie: humans[0].cookie } }),
      env: { DB },
      params: { gameId: String(gameId), handNumber: '1' },
    })

    expect((await getRecap()).status).toBe(404)

    expect((await redeal(gameId, humans[0].cookie)).status).toBe(200)
    const res = await getRecap()
    expect(res.status).toBe(200)
    const digest = await res.json()
    expect(digest.variant).toBe('misdeal')
    expect(digest.misdeal).toEqual({ userId: misdealtUserId })
    expect(Object.keys(digest.dealt)).toHaveLength(5)
    expect(digest.blind).toHaveLength(2)
    expect(digest.tricks).toEqual([])
    expect(digest.scores.every(s => s.scoreDelta === 0)).toBe(true)
  })
})
