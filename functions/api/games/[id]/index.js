import { json, err, requireUser, renewLogin, getDayScoreRange, getScoreTimezone, AuthError } from '../../_helpers.js'
import { getPlayerView } from '../../../../shared/gameEngine.js'
import { readSettings } from '../../../../shared/gameSettings.js'
import { touchPresenceStatement, replaceableFromRows, sweepStaleGames } from '../../_seats.js'
import { loadGameScores } from '../../_scores.js'
import { firstLeadView } from '../../_firstLead.js'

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
              us.lifetime_score,
              (gp.last_seen_at IS NULL OR gp.last_seen_at < datetime('now', '-30 seconds')) AS presence_stale,
              (gp.last_seen_at IS NOT NULL AND gp.last_seen_at < datetime('now', '-2 minutes')) AS is_absent,
              (gp.turn_reset_at IS NULL OR gp.turn_reset_at < datetime('now', '-60 seconds')) AS turn_reset_stale
       FROM users u
       LEFT JOIN game_players gp ON gp.user_id = u.id AND gp.game_id = ?1
       LEFT JOIN user_scores us ON us.user_id = u.id
       WHERE u.id IN (${playerSet})
       ORDER BY gp.seat IS NULL, gp.seat, u.username`
    ).bind(gameId).all()

    // Polling counts as presence for a seated caller (written at most every 30 seconds).
    const callerRow = playerRows.find(p => p.user_id === user.user_id && p.seat !== null)
    if (callerRow && callerRow.presence_stale) {
      await touchPresenceStatement(env.DB, gameId, user.user_id).run()
    }
    const players = playerRows.map(({ presence_stale, is_absent, turn_reset_stale, ...rest }) => rest)

    const timezone = await getScoreTimezone(env.DB)
    const [dayStart, dayEnd] = getDayScoreRange(timezone)
    const scores = await loadGameScores(env.DB, {
      gameId: game.id, isTestGame: settings.is_test_mode, playerSet, dayStart, dayEnd,
    })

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
      score:          scores.get(p.user_id)?.game ?? 0,
      day_score:      scores.get(p.user_id)?.day  ?? 0,
      lifetime_score: p.lifetime_score ?? 0,
      is_game_admin:  p.user_id === adminUserId,
    }))

    // Last completed hand, null before one. The state is read after the game row,
    // and a hand can end in between. Every hand before the current one has ended.
    let lastHandNumber = game.last_hand_number
    if (loadedState?.handNumber > 1) lastHandNumber = Math.max(lastHandNumber ?? 0, loadedState.handNumber - 1)

    let stateView = null
    if (game.status === 'active') {
      if (loadedState) {
        const state = loadedState
        const userId = String(user.user_id)
        const isTestModeAdmin = settings.is_test_mode && user.is_admin
        stateView = isTestModeAdmin ? state : getPlayerView(state, userId)
        // Clients get countdowns, not server clock times.
        const firstLead = firstLeadView(state, playerRows, userId, Date.now(), settings.is_test_mode)
        stateView = { ...stateView, firstLead }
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
      last_hand_number: lastHandNumber,
      settings,
      players:        playersWithScores,
      state:          stateView,
    }), request, env.DB, user)
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    return err(e.message, 500)
  }
}
