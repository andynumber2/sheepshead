import { readSettings } from '../../shared/gameSettings.js'

// The game score and today's score of each player in a game, as a Map of
// user id -> { game, day }. Every open game page polls this, so it must not read
// the players' whole history. The rows are added up here and not with GROUP BY,
// because D1 counts each row again when it has to sort them.
// `playerSet` is SQL that selects the user ids, with ?1 as the game id.
export async function loadGameScores(DB, { gameId, isTestGame, playerSet, dayStart, dayEnd }) {
  // Has no upper limit, so that no hand is missing from the game score if the day
  // ends while this runs. Only the day score stops at dayEnd.
  const { results: recent } = await DB.prepare(`
    SELECT user_id, game_id, delta, recorded_at
    FROM score_events
    WHERE user_id IN (${playerSet}) AND recorded_at >= ?2
  `).bind(gameId, dayStart).all()

  // Usually empty: only a game that runs past midnight has any.
  const { results: earlier } = await DB.prepare(
    'SELECT user_id, delta FROM score_events WHERE game_id = ? AND recorded_at < ?'
  ).bind(gameId, dayStart).all()

  const otherGameIds = new Set(recent.map(row => row.game_id).filter(id => id !== gameId))
  const testGameIds = await loadTestGameIds(DB, otherGameIds)
  if (isTestGame) testGameIds.add(gameId)

  const scores = new Map()
  const add = (userId, kind, delta) => {
    if (!scores.has(userId)) scores.set(userId, { game: 0, day: 0 })
    scores.get(userId)[kind] += delta
  }
  for (const row of earlier) add(row.user_id, 'game', row.delta)
  for (const row of recent) {
    if (row.game_id === gameId) add(row.user_id, 'game', row.delta)
    // Test games never count toward the day score.
    const countsToday = row.recorded_at < dayEnd && !testGameIds.has(row.game_id)
    if (countsToday) add(row.user_id, 'day', row.delta)
  }
  return scores
}

// Which of these games are test games. Looks each game up once, however many
// score rows it has.
async function loadTestGameIds(DB, gameIds) {
  if (gameIds.size === 0) return new Set()
  const { results } = await DB.prepare(
    'SELECT id, settings_json FROM games WHERE id IN (SELECT value FROM json_each(?))'
  ).bind(JSON.stringify([...gameIds])).all()
  const testGames = results.filter(game => readSettings(JSON.parse(game.settings_json)).is_test_mode)
  return new Set(testGames.map(game => game.id))
}
