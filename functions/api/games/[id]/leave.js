import { err, requireUser, AuthError, json } from '../../_helpers.js'
import { loadSeats, isPlayingHuman, reassignAdminStatement, endGameStatement } from '../../_seats.js'

export async function onRequestPost({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = params.id
    const userId = user.user_id

    const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first()
    if (!game) return err('Game not found.', 404)
    if (game.status === 'complete') return err('Game is already complete.')
    if (game.status === 'active') return err('Use leave_now to leave a game in progress.')

    const membership = await env.DB.prepare(
      'SELECT id FROM game_players WHERE game_id = ? AND user_id = ?'
    ).bind(gameId, userId).first()
    if (!membership) return err('You are not in this game.', 403)

    const seats = await loadSeats(env.DB, gameId)
    const remaining = seats.filter(s => s.user_id !== String(userId))
    const ended = !remaining.some(isPlayingHuman)

    const statements = [
      env.DB.prepare('DELETE FROM game_players WHERE game_id = ? AND user_id = ?').bind(gameId, userId),
      reassignAdminStatement(env.DB, gameId),
    ]
    if (ended) statements.push(endGameStatement(env.DB, gameId))
    await env.DB.batch(statements)

    if (ended) return json({ left: true, ended: true })
    return json({ left: true, ended: false, player_count: remaining.length })
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    return err(e.message, 500)
  }
}
