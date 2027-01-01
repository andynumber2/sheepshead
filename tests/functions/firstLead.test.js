// The wait before a bot leads the first card, through the real handlers. Time
// passes by moving the stored times back, so no clock has to be faked.
import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import {
  createTestDb, seedHumanGame, callHandler, getGame, post, readState, count, pauseAfterStateRead, rigDeals, PLAIN_DEAL,
} from './helpers.js'
import { dealHand, pick, goAlone } from '../../shared/gameEngine.js'
import { applyBotDecision } from '../../functions/api/_botHelpers.js'
import { loadSeats } from '../../functions/api/_seats.js'
import { onRequestPost as fillWithBots } from '../../functions/api/games/[id]/fill-with-bots.js'

const TOO_EARLY = 'It is too early for the first card.'

let DB
let dispose
let spy

beforeEach(async () => {
  const db = await createTestDb()
  DB = db.DB
  dispose = db.dispose
})

afterEach(async () => {
  spy?.mockRestore()
  spy = null
  await dispose()
})

async function storeState(gameId, state) {
  await DB.prepare('UPDATE game_state SET state_json = ? WHERE game_id = ?').bind(JSON.stringify(state), gameId).run()
}

// People in the first seats, bots in the rest. The bot in seat 2 picked first,
// plays alone, and leads, so no person has had a turn and everyone may crack.
async function seedFirstLead({ humans = 2, edit = state => state } = {}) {
  const game = await seedHumanGame(DB, { humans })
  const ids = (await loadSeats(DB, game.gameId)).map(seat => seat.user_id)
  let state = pick(dealHand(ids, 1, 1, 1), ids[2])
  state = applyBotDecision(state, ids[2], state).state
  state = { ...goAlone(state, ids[2]), firstLead: { since: Date.now() } }
  await storeState(game.gameId, edit(state, ids))
  return { ...game, ids }
}

async function passTime(gameId, ms) {
  const { state } = await readState(DB, gameId)
  const { since, seen = {}, crackedAt } = state.firstLead
  const firstLead = { since: since - ms, seen: Object.fromEntries(Object.entries(seen).map(([id, at]) => [id, at - ms])) }
  if (crackedAt) firstLead.crackedAt = crackedAt - ms
  await storeState(gameId, { ...state, firstLead })
}

const botPlay = (gameId, person) => post(DB, gameId, { type: 'bot_play' }, person.cookie)
const atTable = (gameId, person, { hand = 1, db = DB } = {}) => post(db, gameId, { type: 'at_table', payload: { hand_number: hand } }, person.cookie)

async function expectTooEarly(res) {
  expect(res.status).toBe(400)
  expect((await res.json()).error).toBe(TOO_EARLY)
}

// Runs `request` and checks that it is answered with ok and saves nothing.
async function expectNoChange(gameId, request) {
  const before = await readState(DB, gameId)
  const res = await request()
  expect(res.status).toBe(200)
  expect(await readState(DB, gameId)).toEqual(before)
}

describe('a bot that leads the first card', () => {
  test('is refused during the wait, and nothing changes', async () => {
    const { gameId, humans } = await seedFirstLead()
    const before = await readState(DB, gameId)
    await expectTooEarly(await botPlay(gameId, humans[0]))
    expect(await readState(DB, gameId)).toEqual(before)
  })

  test('leads 10 seconds after the last person reached the table', async () => {
    const { gameId, humans } = await seedFirstLead()
    await atTable(gameId, humans[0])
    await passTime(gameId, 5000)
    await atTable(gameId, humans[1])
    await passTime(gameId, 9000)
    await expectTooEarly(await botPlay(gameId, humans[0]))
    await passTime(gameId, 1001)
    expect((await botPlay(gameId, humans[0])).status).toBe(200)
    expect((await readState(DB, gameId)).state.currentTrick).toHaveLength(1)
  })

  test('waits 30 seconds for someone who never arrives', async () => {
    const { gameId, humans } = await seedFirstLead()
    await atTable(gameId, humans[0])
    await passTime(gameId, 29000)
    await expectTooEarly(await botPlay(gameId, humans[0]))
    await passTime(gameId, 1001)
    expect((await botPlay(gameId, humans[0])).status).toBe(200)
  })

  test('gives 10 seconds to someone who arrives after the time ran out', async () => {
    const { gameId, humans } = await seedFirstLead({ humans: 1 })
    await passTime(gameId, 120000)
    await atTable(gameId, humans[0])
    await expectTooEarly(await botPlay(gameId, humans[0]))
  })

  test('waits again after a crack', async () => {
    const { gameId, humans } = await seedFirstLead()
    for (const person of humans) await atTable(gameId, person)
    await passTime(gameId, 9000)
    expect((await post(DB, gameId, { type: 'crack' }, humans[1].cookie)).status).toBe(200)
    expect((await getGame(DB, gameId, humans[0].cookie)).state.firstLead.msLeft).toBeGreaterThan(9000)
    await passTime(gameId, 1001)
    await expectTooEarly(await botPlay(gameId, humans[0]))
  })

  test('stops waiting for someone who leaves', async () => {
    const { gameId, humans } = await seedFirstLead()
    await atTable(gameId, humans[0])
    await passTime(gameId, 10001)
    await expectTooEarly(await botPlay(gameId, humans[0]))
    await post(DB, gameId, { type: 'leave_now' }, humans[1].cookie)
    expect((await botPlay(gameId, humans[0])).status).toBe(200)
  })

  test('does not wait in a test game', async () => {
    const { gameId, humans } = await seedFirstLead()
    await DB.prepare("UPDATE games SET settings_json = json_set(settings_json, '$.is_test_mode', json('true')) WHERE id = ?").bind(gameId).run()
    await DB.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').bind(humans[0].userId).run()
    const { state } = await getGame(DB, gameId, humans[0].cookie)
    expect(state.firstLead).toBeNull()
    expect((await botPlay(gameId, humans[0])).status).toBe(200)
  })
})

describe('a person who leads', () => {
  const leads = (state, ids) => ({ ...state, currentLeader: ids[0] })
  const playAny = async (gameId, person) => {
    const { state } = await readState(DB, gameId)
    return post(DB, gameId, { type: 'play_card', payload: { cardId: state.hands[person.userId][0].id } }, person.cookie)
  }

  test('may play at once while another person still reads', async () => {
    const { gameId, humans } = await seedFirstLead({ edit: leads })
    expect((await playAny(gameId, humans[0])).status).toBe(200)
  })

  test('may play right after someone cracked', async () => {
    const { gameId, humans } = await seedFirstLead({ edit: leads })
    expect((await post(DB, gameId, { type: 'crack' }, humans[1].cookie)).status).toBe(200)
    expect((await playAny(gameId, humans[0])).status).toBe(200)
  })

  test('and then leaves: the stand-in bot waits', async () => {
    const edit = (state, ids) => ({ ...leads(state, ids), firstLead: undefined })
    const { gameId, humans } = await seedFirstLead({ edit })
    expect((await post(DB, gameId, { type: 'leave_now' }, humans[0].cookie)).status).toBe(200)
    expect((await readState(DB, gameId)).state.firstLead.since).toBeGreaterThan(0)
    await expectTooEarly(await botPlay(gameId, humans[1]))
  })
})

describe('the "at the table" message', () => {
  test('counts once', async () => {
    const { gameId, humans } = await seedFirstLead()
    await atTable(gameId, humans[0])
    await passTime(gameId, 5000)
    await expectNoChange(gameId, () => atTable(gameId, humans[0]))
  })

  test('does nothing for another hand, or without a hand', async () => {
    const { gameId, humans } = await seedFirstLead()
    await expectNoChange(gameId, () => atTable(gameId, humans[0], { hand: 99 }))
    await expectNoChange(gameId, () => post(DB, gameId, { type: 'at_table' }, humans[0].cookie))
  })

  test('does nothing while a person leads', async () => {
    const { gameId, humans } = await seedFirstLead({ edit: (state, ids) => ({ ...state, currentLeader: ids[1] }) })
    await expectNoChange(gameId, () => atTable(gameId, humans[0]))
  })

  test('leaves no trace in the hand', async () => {
    const { gameId, humans } = await seedFirstLead()
    const moves = () => count(DB, 'SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ?', gameId)
    const before = await moves()
    await atTable(gameId, humans[0])
    expect((await readState(DB, gameId)).state.firstLead.seen[humans[0].userId]).toBeGreaterThan(0)
    expect(await moves()).toBe(before)
  })

  // The first request reads the state, then the second is saved before it writes.
  async function interrupted(gameId, person, meanwhile) {
    const paused = pauseAfterStateRead(DB)
    const first = atTable(gameId, person, { db: paused.DB })
    await paused.reached
    expect((await meanwhile()).status).toBe(200)
    paused.release()
    expect((await first).status).toBe(200)
    return (await readState(DB, gameId)).state
  }

  test('from two people at once: both are kept', async () => {
    const { gameId, humans } = await seedFirstLead()
    const state = await interrupted(gameId, humans[0], () => atTable(gameId, humans[1]))
    expect(Object.keys(state.firstLead.seen).sort()).toEqual(humans.map(h => String(h.userId)).sort())
  })

  test('while someone cracks: both are kept', async () => {
    const { gameId, humans } = await seedFirstLead()
    const state = await interrupted(gameId, humans[0], () => post(DB, gameId, { type: 'crack' }, humans[1].cookie))
    expect(state.crackState).toBe('cracked')
    expect(state.firstLead.crackedAt).toBeGreaterThan(0)
    expect(state.firstLead.seen[humans[0].userId]).toBeGreaterThan(0)
  })
})

describe('the wait starts when bots pick and call at once', () => {
  // `seat` holds four queens and two jacks, so that bot picks.
  const dealFor = seat => {
    const hands = [...PLAIN_DEAL.hands]
    ;[hands[0], hands[seat]] = [hands[seat], hands[0]]
    return { ...PLAIN_DEAL, hands }
  }
  async function expectWait(gameId, person) {
    const { state } = await getGame(DB, gameId, person.cookie)
    expect(state.phase).toBe('playing')
    expect(state.firstLead.waitsForYou).toBe(true)
    expect(state.firstLead.msLeft).toBeGreaterThan(29000)
    await expectTooEarly(await botPlay(gameId, person))
  }

  test('on the first hand of a game', async () => {
    spy = rigDeals(dealFor(1))
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1 })
    await expectWait(gameId, humans[0])
  })

  test('when a paused game goes on', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 1 })
    const { state } = await readState(DB, gameId)
    await storeState(gameId, { ...state, phase: 'paused', nextDealerSeat: 3 })
    await DB.prepare('DELETE FROM game_players WHERE game_id = ? AND seat = 4').bind(gameId).run()
    await DB.prepare("UPDATE games SET status = 'waiting' WHERE id = ?").bind(gameId).run()
    spy = rigDeals(dealFor(4))
    expect((await callHandler(fillWithBots, DB, gameId, { cookie: humans[0].cookie })).status).toBe(200)
    await expectWait(gameId, humans[0])
  })
})

test('the response shows the time, and only whether the table waits for the caller', async () => {
  const { gameId, humans } = await seedFirstLead()
  await atTable(gameId, humans[0])
  const [arrived, missing] = await Promise.all(humans.map(h => getGame(DB, gameId, h.cookie)))
  for (const { state } of [arrived, missing]) expect(Object.keys(state.firstLead).sort()).toEqual(['msLeft', 'waitsForYou'])
  expect(arrived.state.firstLead.waitsForYou).toBe(false)
  expect(missing.state.firstLead.waitsForYou).toBe(true)
  // Each GET reads the clock itself.
  expect(Math.abs(arrived.state.firstLead.msLeft - missing.state.firstLead.msLeft)).toBeLessThan(1000)
  expect(JSON.stringify([arrived, missing])).not.toMatch(/"(since|seen|crackedAt)"/)
})

// The page shows a hand's result when last_hand_number goes up, and reports the
// player at the table when there is no result left to show.
test('a hand that ends while the response is put together counts as ended', async () => {
  const { gameId, humans } = await seedFirstLead()
  expect((await getGame(DB, gameId, humans[0].cookie)).last_hand_number).toBeNull()

  const endHand = async () => {
    const { state } = await readState(DB, gameId)
    await DB.prepare("UPDATE hands SET completed_at = datetime('now') WHERE game_id = ?").bind(gameId).run()
    await storeState(gameId, { ...state, handNumber: 2 })
  }
  const response = await getGame(beforeStateRead(endHand), gameId, humans[0].cookie)
  expect(response.state.handNumber).toBe(2)
  expect(response.last_hand_number).toBe(1)
})

// Wraps DB so that `meanwhile` runs once, just before the game state is read.
function beforeStateRead(meanwhile) {
  let isDone = false
  return new Proxy(DB, {
    get(target, prop) {
      if (prop !== 'prepare') return target[prop].bind(target)
      return sql => {
        const statement = target.prepare(sql)
        if (isDone || !sql.includes('FROM game_state')) return statement
        isDone = true
        return { bind: (...args) => ({ first: async () => { await meanwhile(); return statement.bind(...args).first() } }) }
      }
    },
  })
}
