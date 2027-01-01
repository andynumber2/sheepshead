import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { createTestDb, seedHumanGame, createHuman, callHandler } from './helpers.js'
import { onRequestPost as sendFeedback } from '../../functions/api/games/[id]/feedback.js'
import { MAX_FEEDBACK_LENGTH, MAX_FEEDBACK_PER_USER_PER_DAY, MAX_FEEDBACK_PER_DAY } from '../../shared/feedback.js'

let DB
let dispose
let gameId
let cookie
let userId

beforeEach(async () => {
  const db = await createTestDb()
  DB = db.DB
  dispose = db.dispose
  const seeded = await seedHumanGame(DB)
  gameId = seeded.gameId
  cookie = seeded.humans[0].cookie
  userId = seeded.humans[0].userId
  await DB.prepare('DELETE FROM hand_actions WHERE game_id = ?').bind(gameId).run()
  await addAction(1, 0, 300)
  await addAction(1, 1, 200)
  await addAction(1, 2, 100)
  await addAction(2, 0, 50)
})
afterEach(() => dispose())

const addAction = (hand, seq, secondsAgo) => DB.prepare(
  "INSERT INTO hand_actions (game_id, hand_number, seq, type, created_at) VALUES (?, ?, ?, 'pass', datetime('now', ?))"
).bind(gameId, hand, seq, `-${secondsAgo} seconds`).run()
const send = (body = {}, as = cookie, game = gameId) => callHandler(sendFeedback, DB, game, { cookie: as, body: { message: 'Too fast', hand_number: 1, ...body } })
const rows = async () => (await DB.prepare('SELECT * FROM feedback ORDER BY id').all()).results
const fill = (count, sender, when = '-0 seconds') => DB.prepare(
  `INSERT INTO feedback (user_id, game_id, hand_number, message, created_at)
   SELECT ?, 1, 1, 'x', datetime('now', ?) FROM json_each(?)`
).bind(sender, when, JSON.stringify(Array(count).fill(0))).run()

describe('what is stored', () => {
  test('the message, the sender, the place in the game, and the device', async () => {
    const res = await send({ message: '  <b>Too</b> fast\n', screen: '390x844', build: 'abc1234' })
    expect(res.status).toBe(201)
    expect(await rows()).toEqual([expect.objectContaining({
      user_id: userId, game_id: gameId, hand_number: 1, seq: 2, message: '<b>Too</b> fast', screen: '390x844', build: 'abc1234',
    })])
  })

  test('the last action from before the sender started writing', async () => {
    await send({ seconds_ago: 150 })
    expect((await rows())[0].seq).toBe(1)
  })

  test('the hand on the sender\'s screen, even when the game is in the next one', async () => {
    await send({ hand_number: 1 })
    await send({ hand_number: 2 })
    expect((await rows()).map(r => [r.hand_number, r.seq])).toEqual([[1, 2], [2, 0]])
  })

  test('a long or odd device detail is shortened or left out, never refused', async () => {
    expect((await send({ screen: { a: 1 }, build: 'x'.repeat(500) })).status).toBe(201)
    const [row] = await rows()
    expect(row.screen).toBeNull()
    expect(row.build).toHaveLength(40)
  })

  test('it stays when its game or its sender is deleted', async () => {
    const { userId: otherId, cookie: other } = await createHuman(DB)
    await send({}, other)
    await DB.prepare('DELETE FROM games WHERE id = ?').bind(gameId).run()
    await DB.prepare('DELETE FROM users WHERE id = ?').bind(otherId).run()
    expect(await rows()).toEqual([expect.objectContaining({ user_id: null, game_id: gameId, hand_number: 1, seq: 2 })])
  })
})

describe('what is refused', () => {
  test('someone who is not signed in', async () => {
    expect((await send({}, 'none=1')).status).toBe(401)
    expect(await rows()).toEqual([])
  })

  test.each([
    ['no text', { message: ' \n ' }, 400],
    ['a message that is not text', { message: 5 }, 400],
    ['a missing hand number', { hand_number: undefined }, 400],
    ['a negative time', { seconds_ago: -1 }, 400],
    ['a hand that was never played', { hand_number: 99 }, 404],
  ])('%s', async (name, body, status) => {
    expect((await send(body)).status).toBe(status)
    expect(await rows()).toEqual([])
  })

  test('a message over the length limit, saying what the limit is', async () => {
    expect((await send({ message: 'x'.repeat(MAX_FEEDBACK_LENGTH) })).status).toBe(201)
    const res = await send({ message: 'x'.repeat(MAX_FEEDBACK_LENGTH + 1) })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('1000 characters')
  })

  test('more than the daily limit for one player; others can still send', async () => {
    await fill(MAX_FEEDBACK_PER_USER_PER_DAY - 1, userId)
    expect((await send()).status).toBe(201)
    const res = await send()
    expect(res.status).toBe(429)
    expect((await res.json()).error).toMatch(/^You have sent 10 messages today/)
    const { cookie: other } = await createHuman(DB)
    expect((await send({}, other)).status).toBe(201)
  })

  test('more than the daily limit for the whole app', async () => {
    await fill(MAX_FEEDBACK_PER_DAY, null)
    const res = await send()
    expect(res.status).toBe(429)
    expect((await res.json()).error).toMatch(/^We have received too much feedback today/)
  })

  test('messages from an earlier day do not count', async () => {
    await fill(MAX_FEEDBACK_PER_DAY, userId, '-2 days')
    expect((await send()).status).toBe(201)
  })

  test('requests sent at the same moment cannot pass the limit together', async () => {
    await fill(MAX_FEEDBACK_PER_USER_PER_DAY - 1, userId)
    const statuses = await Promise.all([1, 2, 3, 4].map(async () => (await send()).status))
    expect(statuses.sort()).toEqual([201, 429, 429, 429])
  })
})
