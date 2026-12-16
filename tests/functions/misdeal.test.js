import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import {
  createTestDb, seedHumanGame, getGame, readState,
  rigDeals, MISDEAL_DEAL, PLAIN_DEAL,
} from './helpers.js'
import { dealNextHand, getNextActor } from '../../functions/api/_botHelpers.js'
import { MISDEAL_WAIT_MS } from '../../functions/api/_deal.js'
import { playerMarker } from '../../shared/gameEngine.js'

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
    expect(state.log).toContain(`Misdeal: ${playerMarker(misdealt)} has no face, no ace, no trump.`)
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
    expect(next.log.at(-1)).toBe(`Misdeal: ${playerMarker(misdealt)} has no face, no ace, no trump.`)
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
