import { json, err, requireUser, renewLogin, getDayScoreRange, getScoreTimezone, notTestGameSql, AuthError } from '../../_helpers.js'
import { getPlayerView } from '../../../../shared/gameEngine.js'
import { readSettings } from '../../../../shared/gameSettings.js'
import { touchPresenceStatement, replaceableFromRows, sweepStaleGames } from '../../_seats.js'

export async function onRequestGet({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = params.id

    const game = await env.DB.prepare(
      `SELECT *, updated_at < datetime('now', '-2 hours') AS is_stale,
              (SELECT MAX(hand_number) FROM hands
                WHERE game_id = games.id AND completed_at IS NOT NULL) AS last_hand_number
       FROM games WHERE id = ?`
    ).bind(gameId).first()
    if (!game) return err('Game not found.', 404)

    // Complete a stale game only when the loaded row says it is stale.
    if (game.is_stale && (game.status === 'waiting' || game.status === 'active')) {
      await sweepStaleGames(env.DB, gameId)
      game.status = 'complete'
    }

    const settings = readSettings(JSON.parse(game.settings_json))

    // A finished game lists everyone who played it, including people who left.
    const playerSet = game.status === 'complete'
      ? `SELECT user_id FROM hand_players WHERE game_id = ?1
         UNION SELECT user_id FROM game_players WHERE game_id = ?1`
      : 'SELECT user_id FROM game_players WHERE game_id = ?1'

    const { results: playerRows } = await env.DB.prepare(
      `SELECT gp.seat, u.id AS user_id, gp.stand_in, gp.leave_after_hand, u.username, u.is_bot, u.bot_type,
              (gp.last_seen_at IS NULL OR gp.last_seen_at < datetime('now', '-30 seconds')) AS presence_stale,
              (gp.last_seen_at IS NOT NULL AND gp.last_seen_at < datetime('now', '-2 minutes')) AS is_absent,
              (gp.turn_reset_at IS NULL OR gp.turn_reset_at < datetime('now', '-60 seconds')) AS turn_reset_stale
       FROM users u
       LEFT JOIN game_players gp ON gp.user_id = u.id AND gp.game_id = ?1
       WHERE u.id IN (${playerSet})
       ORDER BY gp.seat IS NULL, gp.seat, u.username`
    ).bind(gameId).all()

    // Polling counts as presence for a seated caller (written at most every 30 seconds).
    const callerRow = playerRows.find(p => p.user_id === user.user_id && p.seat !== null)
    if (callerRow && callerRow.presence_stale) {
      await touchPresenceStatement(env.DB, gameId, user.user_id).run()
    }
    const players = playerRows.map(({ presence_stale, is_absent, turn_reset_stale, ...rest }) => rest)

    // Lifetime from user_scores cache; game score and day score from bounded score_events queries
    const timezone = await getScoreTimezone(env.DB)
    const [dayStart, dayEnd] = getDayScoreRange(timezone)

    const { results: gameScoreRows } = await env.DB.prepare(`
      SELECT user_id, SUM(delta) AS game_score
      FROM score_events
      WHERE game_id = ?1 AND user_id IN (${playerSet})
      GROUP BY user_id
    `).bind(gameId).all()

    const { results: dayScoreRows } = await env.DB.prepare(`
      SELECT user_id, SUM(delta) AS day_score
      FROM score_events
      WHERE user_id IN (${playerSet})
        AND recorded_at >= ?2 AND recorded_at < ?3
        AND ${notTestGameSql('score_events.game_id')}
      GROUP BY user_id
    `).bind(gameId, dayStart, dayEnd).all()

    const { results: lifetimeRows } = await env.DB.prepare(`
      SELECT user_id, lifetime_score
      FROM user_scores
      WHERE user_id IN (${playerSet})
    `).bind(gameId).all()

    const gameScoreMap = Object.fromEntries(gameScoreRows.map(r => [r.user_id, r.game_score]))
    const dayScoreMap  = Object.fromEntries(dayScoreRows.map(r => [r.user_id, r.day_score]))
    const lifetimeMap = Object.fromEntries(lifetimeRows.map(r => [r.user_id, r.lifetime_score]))

    const adminUserId = game.admin_user_id

    let replaceable = new Set()
    let callerCanReplace = false
    let loadedState = null
    if (game.status === 'active') {
      const stateRow = await env.DB.prepare(
        `SELECT state_json,
                (SELECT MAX(created_at) FROM hand_actions
                  WHERE game_id = ?1 AND hand_number = json_extract(state_json, '$.handNumber'))
                  < datetime('now', '-60 seconds') AS actions_idle
         FROM game_state WHERE game_id = ?1`
      ).bind(gameId).first()
      if (stateRow) loadedState = JSON.parse(stateRow.state_json)
      callerCanReplace = !!callerRow && !callerRow.is_bot && callerRow.stand_in === null
      if (callerCanReplace) {
        replaceable = replaceableFromRows(playerRows, loadedState, !!stateRow?.actions_idle)
      }
    }

    const playersWithScores = players.map(p => ({
      ...p,
      stand_in:         p.stand_in ?? null,
      leave_after_hand: !!p.leave_after_hand,
      can_be_replaced:  callerCanReplace && p.user_id !== user.user_id && replaceable.has(String(p.user_id)),
      score:          gameScoreMap[p.user_id] ?? 0,
      day_score:      dayScoreMap[p.user_id]  ?? 0,
      lifetime_score: lifetimeMap[p.user_id]            ?? 0,
      is_game_admin:  p.user_id === adminUserId,
    }))

    let stateView = null
    if (game.status === 'active') {
      if (loadedState) {
        const state = loadedState
        const userId = String(user.user_id)
        const isTestModeAdmin = settings.is_test_mode && user.is_admin
        stateView = isTestModeAdmin ? state : getPlayerView(state, userId)
        // Clients get a countdown, not the server clock time.
        if (stateView.misdeal) {
          const { redealAt, ...misdeal } = stateView.misdeal
          const secondsLeft = Math.max(0, Math.ceil((redealAt - Date.now()) / 1000))
          stateView = { ...stateView, misdeal: { ...misdeal, secondsLeft } }
        }
      }
    }

    return await renewLogin(json({
      id:             game.id,
      name:           game.name,
      status:         game.status,
      is_admin:       game.admin_user_id === user.user_id,
      admin_user_id:  adminUserId,
      last_hand_number: game.last_hand_number,   // last completed hand, null before one
      settings,
      players:        playersWithScores,
      state:          stateView,
    }), request, env.DB, user)
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    return err(e.message, 500)
  }
}
