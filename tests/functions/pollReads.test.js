// Every open game page polls the game GET, so its cost must not grow with the
// players' history (#273), and the scores it shows must stay the same.
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { countRowsRead, createTestDb, getGame, seedHumanGame } from './helpers.js'
import { getDayScoreRange } from '../../functions/api/_helpers.js'
import { loadGameScores } from '../../functions/api/_scores.js'

const NOW = "datetime('now')"
const LONG_AGO = "datetime('now', '-10 days')"
const TWO_DAYS_AGO = "datetime('now', '-2 days')"

let DB
let dispose

beforeEach(async () => {
  const created = await createTestDb()
  DB = created.DB
  dispose = created.dispose
})

afterEach(() => dispose())

async function seed(settings = {}) {
  const { gameId, humans } = await seedHumanGame(DB, { humans: 2, settings })
  const { results } = await DB.prepare('SELECT user_id FROM game_players WHERE game_id = ?').bind(gameId).all()
  return { gameId, userIds: results.map(r => r.user_id), cookie: humans[1].cookie, viewer: humans[1].userId }
}

async function otherGame(userId, settings = {}) {
  const { meta } = await DB.prepare(
    "INSERT INTO games (name, settings_json, created_by, status) VALUES ('other game', ?, ?, 'complete')"
  ).bind(JSON.stringify(settings), userId).run()
  return meta.last_row_id
}

// One score row of +1 for each player and hand. `when` is an SQL expression.
async function addHands(gameId, userIds, hands, when) {
  await DB.prepare(`
    WITH RECURSIVE hand(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM hand WHERE n < ?1)
    INSERT INTO score_events (user_id, game_id, hand_number, delta, recorded_at)
    SELECT player.value, ?2, hand.n, 1, ${when} FROM hand, json_each(?3) AS player
  `).bind(hands, gameId, JSON.stringify(userIds)).run()
}

async function rowsPerPoll({ gameId, cookie }) {
  const counter = countRowsRead(DB)
  const game = await getGame(counter.DB, gameId, cookie)
  expect(game.players).toHaveLength(5)
  return counter.rows()
}

async function expectScores({ gameId, cookie, userIds }, expected) {
  const { players } = await getGame(DB, gameId, cookie)
  for (const userId of userIds) {
    expect(players.find(p => p.user_id === userId)).toMatchObject(expected)
  }
}

describe('rows read by one poll', () => {
  test('a poll reads the same number of rows however long the history is', async () => {
    const game = await seed()
    await addHands(game.gameId, game.userIds, 16, NOW)
    await rowsPerPoll(game)   // the first poll also reads the time zone setting, which is then remembered
    const before = await rowsPerPoll(game)
    await addHands(await otherGame(game.viewer), game.userIds, 500, LONG_AGO)
    const after = await rowsPerPoll(game)
    expect(before).toBeLessThanOrEqual(150)
    expect(after).toBe(before)
  })

  test('hands from another game today add about 5 rows each', async () => {
    const game = await seed()
    await addHands(game.gameId, game.userIds, 16, NOW)
    const before = await rowsPerPoll(game)
    await addHands(await otherGame(game.viewer), game.userIds, 10, NOW)
    const after = await rowsPerPoll(game)
    expect(after - before).toBeLessThanOrEqual(60)
  })
})

describe('scores shown by a poll', () => {
  test('a second game today counts toward the day score only', async () => {
    const game = await seed()
    await addHands(game.gameId, game.userIds, 3, NOW)
    await addHands(await otherGame(game.viewer), game.userIds, 2, NOW)
    await expectScores(game, { score: 3, day_score: 5 })
  })

  test('a test game today stays out of the day score of a normal game', async () => {
    const game = await seed()
    await addHands(game.gameId, game.userIds, 3, NOW)
    await addHands(await otherGame(game.viewer, { is_test_mode: true }), game.userIds, 2, NOW)
    await expectScores(game, { score: 3, day_score: 3 })
  })

  test('a test game shows its own score and no day score from it', async () => {
    const game = await seed({ is_test_mode: true })
    await addHands(game.gameId, game.userIds, 3, NOW)
    await addHands(await otherGame(game.viewer), game.userIds, 2, NOW)
    await expectScores(game, { score: 3, day_score: 2 })
  })

  test('a game that runs past midnight keeps its whole score', async () => {
    const game = await seed()
    await addHands(game.gameId, game.userIds, 4, TWO_DAYS_AGO)
    await addHands(game.gameId, game.userIds, 3, NOW)
    await expectScores(game, { score: 7, day_score: 3 })
  })

  test('a score recorded exactly at midnight counts once, as today', async () => {
    const game = await seed()
    const [dayStart] = getDayScoreRange('America/Chicago')
    await addHands(game.gameId, game.userIds, 1, `'${dayStart}'`)
    await addHands(game.gameId, game.userIds, 1, `datetime('${dayStart}', '-1 second')`)
    await expectScores(game, { score: 2, day_score: 1 })
  })

  // The day can end while a request runs, and its computed end can be an hour
  // early on the evening before the clocks go forward.
  test('a hand recorded after the end of the day still counts in the game score', async () => {
    const game = await seed()
    const [dayStart] = getDayScoreRange('America/Chicago')
    await addHands(game.gameId, game.userIds, 1, `datetime('${dayStart}', '+2 hours')`)
    const scores = await loadGameScores(DB, {
      gameId: game.gameId,
      isTestGame: false,
      playerSet: 'SELECT user_id FROM game_players WHERE game_id = ?1',
      dayStart,
      dayEnd: dayStart,
    })
    expect(scores.get(game.viewer)).toEqual({ game: 1, day: 0 })
  })

  test('a finished game still shows the score of someone who left', async () => {
    const game = await seed()
    await addHands(game.gameId, game.userIds, 2, TWO_DAYS_AGO)
    await addHands(game.gameId, game.userIds, 1, NOW)
    const left = game.userIds.find(id => id !== game.viewer)
    // Dealing the hand recorded who plays in it.
    const played = await DB.prepare('SELECT COUNT(*) AS n FROM hand_players WHERE game_id = ?').bind(game.gameId).first()
    expect(played.n).toBe(5)
    await DB.prepare('DELETE FROM game_players WHERE game_id = ? AND user_id = ?').bind(game.gameId, left).run()
    await DB.prepare("UPDATE games SET status = 'complete' WHERE id = ?").bind(game.gameId).run()
    await expectScores(game, { score: 3, day_score: 1 })
  })
})
