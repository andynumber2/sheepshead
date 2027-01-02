import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  createTestDb, createHuman, seedGame, seedHumanGame, callHandler, count, readState,
  failStartBatch, pauseAfterStateRead, pauseAfterSeatsRead, LOAD_SEATS_READ,
} from './helpers.js'
import { onRequestPost as fillWithBots } from '../../functions/api/games/[id]/fill-with-bots.js'
import { onRequestPost as joinPost } from '../../functions/api/games/[id]/join.js'
import { onRequestPost as leavePost } from '../../functions/api/games/[id]/leave.js'
import { onRequestPost as endPost } from '../../functions/api/games/[id]/end.js'
import { onRequest as lobby } from '../../functions/api/games/index.js'

// While allPass.on is true, every bot passes instead of picking or blitzing.
const allPass = vi.hoisted(() => ({ on: false }))
vi.mock('../../shared/botStrategy.js', async importOriginal => {
  const real = await importOriginal()
  return {
    ...real,
    decidePick: (...args) => {
      if (allPass.on) return false
      return real.decidePick(...args)
    },
    decideBlitz: (...args) => {
      if (allPass.on) return false
      return real.decideBlitz(...args)
    },
  }
})

const CONFLICT = 'The game changed. Please try again.'

let DB

beforeEach(async () => {
  DB = await createTestDb()
})

afterEach(() => {
  allPass.on = false
})

// A waiting game with `humans` human seats (0..n-1) and no deal yet.
async function waitingGame(humans) {
  const people = []
  for (let i = 0; i < humans; i++) people.push(await createHuman(DB))
  const settings = {
    no_pick_variant: 'leasters', doubler_multiplier: 1, is_test_mode: false,
    reveal_partner: false, double_on_bump: true, misdeal: false,
  }
  const game = await DB.prepare(
    "INSERT INTO games (name, settings_json, created_by, admin_user_id) VALUES ('test game', ?, ?, ?)"
  ).bind(JSON.stringify(settings), people[0].userId, people[0].userId).run()
  const gameId = game.meta.last_row_id
  for (let seat = 0; seat < people.length; seat++) {
    await DB.prepare(
      "INSERT INTO game_players (game_id, user_id, seat, last_seen_at) VALUES (?, ?, ?, datetime('now'))"
    ).bind(gameId, people[seat].userId, seat).run()
  }
  return { gameId, humans: people }
}

// Turns a started game into one paused after hand 3 with seat 4 open, as
// dealNextHand leaves it when a seat departs.
async function pauseGame(gameId) {
  const { state } = await readState(DB, gameId)
  const paused = { ...state, phase: 'paused', handNumber: 3, dealerSeat: 2 }
  await DB.prepare('UPDATE game_state SET state_json = ? WHERE game_id = ?')
    .bind(JSON.stringify(paused), gameId).run()
  await DB.prepare('DELETE FROM hand_actions WHERE game_id = ?').bind(gameId).run()
  await DB.prepare('DELETE FROM hand_players WHERE game_id = ?').bind(gameId).run()
  await DB.prepare('DELETE FROM hands WHERE game_id = ?').bind(gameId).run()
  for (const n of [1, 2, 3]) {
    await DB.prepare('INSERT INTO hands (game_id, hand_number) VALUES (?, ?)').bind(gameId, n).run()
  }
  await DB.prepare('DELETE FROM game_players WHERE game_id = ? AND seat = 4').bind(gameId).run()
  await DB.prepare("UPDATE games SET status = 'waiting' WHERE id = ?").bind(gameId).run()
}

async function seatList(gameId) {
  const { results } = await DB.prepare(
    'SELECT seat, user_id FROM game_players WHERE game_id = ? ORDER BY seat'
  ).bind(gameId).all()
  return results.map(row => [row.seat, row.user_id])
}

async function status(gameId) {
  const row = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
  return row.status
}

function handCount(gameId, handNumber) {
  return count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ? AND hand_number = ?', gameId, handNumber)
}

function handPlayerCount(gameId, handNumber) {
  return count(DB, 'SELECT COUNT(*) AS n FROM hand_players WHERE game_id = ? AND hand_number = ?', gameId, handNumber)
}

function stateCount(gameId) {
  return count(DB, 'SELECT COUNT(*) AS n FROM game_state WHERE game_id = ?', gameId)
}

function fill(db, gameId, cookie) {
  return callHandler(fillWithBots, db, gameId, { cookie })
}

function join(db, gameId, cookie) {
  return callHandler(joinPost, db, gameId, { cookie })
}

describe('more bots than the database starts with', () => {
  // A new game with one person and four bots.
  async function startWithBots() {
    const { gameId, humans } = await waitingGame(1)
    const res = await fill(DB, gameId, humans[0].cookie)
    expect(await res.json()).toEqual({ ok: true, started: true })
    return gameId
  }

  // Five games with four bots each use all 20.
  async function useEveryBot() {
    for (let i = 0; i < 5; i++) await startWithBots()
  }

  // The names of the bots that were added, oldest first. Seated ones only, so an unused bot fails a test.
  async function addedBots() {
    const { results } = await DB.prepare(
      `SELECT u.username FROM users u JOIN game_players gp ON gp.user_id = u.id
       WHERE u.bot_type = 'play' ORDER BY u.id LIMIT -1 OFFSET 20`
    ).all()
    return results.map(row => row.username)
  }

  test('bots can be added again and again, past the end of the name list', async () => {
    await useEveryBot()
    for (let i = 0; i < 5; i++) await startWithBots()
    const names = await addedBots()
    expect(names).toHaveLength(20)
    expect(names.slice(0, 2)).toEqual(['Lucas', 'Mia'])
    expect(names.slice(15, 18)).toEqual(['Riley', 'Lucas2', 'Mia2'])
  })

  test('a name that a person has is skipped', async () => {
    const { userId } = await createHuman(DB)
    await DB.prepare("UPDATE users SET username = 'Lucas' WHERE id = ?").bind(userId).run()
    await useEveryBot()
    await startWithBots()
    expect(await addedBots()).toEqual(['Mia', 'Liam', 'Harper', 'Ethan'])
  })

  test('two games that add bots at the same moment both start, with different bots', async () => {
    await useEveryBot()
    const games = [await waitingGame(1), await waitingGame(1)]
    const answers = await Promise.all(games.map(({ gameId, humans }) => fill(DB, gameId, humans[0].cookie)))
    expect(answers.map(res => res.status)).toEqual([200, 200])
    const names = await addedBots()
    expect(names).toHaveLength(8)
    expect(new Set(names).size).toBe(8)
  })
})

describe('a failed start changes nothing', () => {
  test('fill: the game keeps its seats and stays waiting, and a retry deals', async () => {
    const { gameId, humans } = await waitingGame(2)
    const seatsBefore = await seatList(gameId)

    const res = await fill(failStartBatch(DB), gameId, humans[0].cookie)
    expect(res.status).toBe(500)
    expect(await seatList(gameId)).toEqual(seatsBefore)
    expect(await status(gameId)).toBe('waiting')
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ?', gameId)).toBe(0)
    expect(await stateCount(gameId)).toBe(0)

    const retry = await fill(DB, gameId, humans[0].cookie)
    expect(retry.status).toBe(200)
    expect(await status(gameId)).toBe('active')
    expect(await handCount(gameId, 1)).toBe(1)
    expect(await handPlayerCount(gameId, 1)).toBe(5)
  })

  test('join of the last seat: the joiner is not seated, and a retry deals', async () => {
    const { gameId } = await waitingGame(4)
    const seatsBefore = await seatList(gameId)
    const joiner = await createHuman(DB)

    const res = await join(failStartBatch(DB), gameId, joiner.cookie)
    expect(res.status).toBe(500)
    expect(await seatList(gameId)).toEqual(seatsBefore)
    expect(await status(gameId)).toBe('waiting')
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ?', gameId)).toBe(0)
    expect(await stateCount(gameId)).toBe(0)

    const retry = await join(DB, gameId, joiner.cookie)
    expect(retry.status).toBe(200)
    expect(await status(gameId)).toBe('active')
    expect(await handPlayerCount(gameId, 1)).toBe(5)
  })

  test('fill of a paused game: its state and version are unchanged, and a retry deals', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    await pauseGame(gameId)
    const before = await readState(DB, gameId)
    const seatsBefore = await seatList(gameId)

    const res = await fill(failStartBatch(DB), gameId, humans[0].cookie)
    expect(res.status).toBe(500)
    expect(await readState(DB, gameId)).toEqual(before)
    expect(await seatList(gameId)).toEqual(seatsBefore)
    expect(await status(gameId)).toBe('waiting')
    expect(await handCount(gameId, 4)).toBe(0)

    const retry = await fill(DB, gameId, humans[0].cookie)
    expect(retry.status).toBe(200)
    expect(await handCount(gameId, 4)).toBe(1)
    expect(await handPlayerCount(gameId, 4)).toBe(5)
  })
})

describe('requests that race to start a game', () => {
  async function raceForLastSeat(gameId) {
    const first = await createHuman(DB)
    const second = await createHuman(DB)
    const paused = pauseAfterStateRead(DB)
    const pendingSecond = join(paused.DB, gameId, second.cookie)
    await paused.reached
    const a = await join(DB, gameId, first.cookie)
    paused.release()
    const b = await pendingSecond
    return { a, b, first }
  }

  test('two humans join the last seat of a new game: one starts it, one gets a conflict', async () => {
    const { gameId } = await waitingGame(4)

    const { a, b, first } = await raceForLastSeat(gameId)

    expect(a.status).toBe(200)
    expect(b.status).toBe(409)
    expect((await b.json()).error).toBe(CONFLICT)
    const seats = await seatList(gameId)
    expect(seats).toHaveLength(5)
    expect(seats[4]).toEqual([4, first.userId])
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ?', gameId)).toBe(1)
    expect(await handPlayerCount(gameId, 1)).toBe(5)
  })

  test('two humans join the last seat of a paused game: one resumes it, one gets a conflict', async () => {
    const { gameId } = await seedHumanGame(DB)
    await pauseGame(gameId)
    const before = await readState(DB, gameId)

    const { a, b, first } = await raceForLastSeat(gameId)

    expect(a.status).toBe(200)
    expect(b.status).toBe(409)
    expect((await b.json()).error).toBe(CONFLICT)
    const seats = await seatList(gameId)
    expect(seats).toHaveLength(5)
    expect(seats[4]).toEqual([4, first.userId])
    expect(await handCount(gameId, 4)).toBe(1)
    expect(await handPlayerCount(gameId, 4)).toBe(5)
    expect((await readState(DB, gameId)).version).toBe(before.version + 1)
  })

  test('two fill requests on a new game: one deals, one gets a conflict', async () => {
    const { gameId, humans } = await waitingGame(1)

    const paused = pauseAfterStateRead(DB)
    const pendingSecond = fill(paused.DB, gameId, humans[0].cookie)
    await paused.reached
    const a = await fill(DB, gameId, humans[0].cookie)
    paused.release()
    const b = await pendingSecond

    expect(a.status).toBe(200)
    expect(b.status).toBe(409)
    expect((await b.json()).error).toBe(CONFLICT)
    expect(await seatList(gameId)).toHaveLength(5)
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ?', gameId)).toBe(1)
    expect(await handPlayerCount(gameId, 1)).toBe(5)
  })

  test('two humans join the same seat when it is not the last: one is seated, one gets a conflict', async () => {
    const { gameId } = await waitingGame(2)
    const first = await createHuman(DB)
    const second = await createHuman(DB)

    const paused = pauseAfterSeatsRead(DB)
    const pendingSecond = join(paused.DB, gameId, second.cookie)
    await paused.reached
    const a = await join(DB, gameId, first.cookie)
    paused.release()
    const b = await pendingSecond

    expect(a.status).toBe(200)
    expect(b.status).toBe(409)
    expect((await b.json()).error).toBe(CONFLICT)
    const seats = await seatList(gameId)
    expect(seats).toHaveLength(3)
    expect(seats[2]).toEqual([2, first.userId])
    expect(await status(gameId)).toBe('waiting')
  })

  test('a player who leaves while the game is starting makes the start a conflict', async () => {
    const { gameId, humans } = await waitingGame(3)

    const paused = pauseAfterStateRead(DB)
    const pendingFill = fill(paused.DB, gameId, humans[0].cookie)
    await paused.reached
    const left = await callHandler(leavePost, DB, gameId, { cookie: humans[1].cookie })
    expect(left.status).toBe(200)
    paused.release()
    const res = await pendingFill

    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe(CONFLICT)
    expect(await status(gameId)).toBe('waiting')
    expect(await seatList(gameId)).toEqual([[0, humans[0].userId], [2, humans[2].userId]])
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ?', gameId)).toBe(0)
    expect(await stateCount(gameId)).toBe(0)
  })
})

describe('a starting game whose bots all pass', () => {
  test.each(['doublers', 'schwanzers'])('with %s, hand 2 is dealt to all five seats', async variant => {
    allPass.on = true
    const { gameId } = await seedGame(DB, { noPickVariant: variant })

    expect(await handCount(gameId, 2)).toBe(1)
    expect(await handPlayerCount(gameId, 2)).toBe(5)
    const deal = await DB.prepare(
      "SELECT payload_json FROM hand_actions WHERE game_id = ? AND hand_number = 2 AND type = 'deal'"
    ).bind(gameId).first()
    expect(Object.keys(JSON.parse(deal.payload_json).hands)).toHaveLength(5)
    if (variant === 'schwanzers') {
      expect(await count(DB, 'SELECT COUNT(*) AS n FROM score_events WHERE game_id = ? AND hand_number = 1', gameId)).toBe(5)
    }
  })
})

describe('test-mode create', () => {
  async function createTestGame(db) {
    const admin = await createHuman(DB)
    await DB.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').bind(admin.userId).run()
    const res = await callHandler(lobby, db, 0, {
      method: 'POST', cookie: admin.cookie, body: { name: 'test', settings: { is_test_mode: true } },
    })
    const game = await DB.prepare('SELECT id FROM games WHERE created_by = ?').bind(admin.userId).first()
    return { res, admin, gameId: game.id }
  }

  test('starts with five seats', async () => {
    const { res, gameId } = await createTestGame(DB)
    expect(res.status).toBe(201)
    expect(await seatList(gameId)).toHaveLength(5)
    expect(await status(gameId)).toBe('active')
    expect(await handPlayerCount(gameId, 1)).toBe(5)
  })

  test('a failed start leaves only the admin seated in the waiting game', async () => {
    const { res, admin, gameId } = await createTestGame(failStartBatch(DB))
    expect(res.status).toBe(500)
    expect(await seatList(gameId)).toEqual([[0, admin.userId]])
    expect(await status(gameId)).toBe('waiting')
  })
})

describe('seat changes that race a start or an end', () => {
  function leave(db, gameId, cookie) {
    return callHandler(leavePost, db, gameId, { cookie })
  }

  test('a leave that loses to a start gets a conflict and the game keeps five seats', async () => {
    const { gameId, humans } = await waitingGame(3)

    const paused = pauseAfterSeatsRead(DB, LOAD_SEATS_READ)
    const pendingLeave = leave(paused.DB, gameId, humans[1].cookie)
    await paused.reached
    const started = await fill(DB, gameId, humans[0].cookie)
    expect(started.status).toBe(200)
    paused.release()
    const res = await pendingLeave

    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe(CONFLICT)
    expect(await status(gameId)).toBe('active')
    expect(await seatList(gameId)).toHaveLength(5)
    expect(await handPlayerCount(gameId, 1)).toBe(5)
  })

  test('a join that loses to End game gets a conflict and is not seated', async () => {
    const { gameId, humans } = await waitingGame(2)
    const joiner = await createHuman(DB)

    const paused = pauseAfterSeatsRead(DB)
    const pendingJoin = join(paused.DB, gameId, joiner.cookie)
    await paused.reached
    const ended = await callHandler(endPost, DB, gameId, { cookie: humans[0].cookie })
    expect(ended.status).toBe(200)
    paused.release()
    const res = await pendingJoin

    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe(CONFLICT)
    expect(await status(gameId)).toBe('complete')
    expect(await seatList(gameId)).toHaveLength(2)
  })

  test('the last two humans leaving at once both succeed and the game ends', async () => {
    const { gameId, humans } = await waitingGame(2)

    const paused = pauseAfterSeatsRead(DB, LOAD_SEATS_READ)
    const pendingSecond = leave(paused.DB, gameId, humans[1].cookie)
    await paused.reached
    const first = await leave(DB, gameId, humans[0].cookie)
    paused.release()
    const second = await pendingSecond

    expect(first.status).toBe(200)
    expect((await first.json()).ended).toBe(false)
    expect(second.status).toBe(200)
    expect((await second.json()).ended).toBe(true)
    expect(await seatList(gameId)).toEqual([])
    expect(await status(gameId)).toBe('complete')
  })

  test('the last human leaving alone still ends the game', async () => {
    const { gameId, humans } = await waitingGame(1)

    const res = await leave(DB, gameId, humans[0].cookie)

    expect(res.status).toBe(200)
    expect((await res.json()).ended).toBe(true)
    expect(await status(gameId)).toBe('complete')
  })
})
