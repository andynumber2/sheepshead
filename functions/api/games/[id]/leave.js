import { err, requireUser, AuthError, json } from '../../_helpers.js'
import {
  loadSeats, reassignAdminStatement, stillWaitingGuard, isWaiting, endIfNoPlayingHumanStatement,
} from '../../_seats.js'
import { ConflictError } from '../../_gameWrites.js'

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

    // The guard rolls the leave back if the game started or ended since the
    // read above. Whether the game ends is decided in the batch, not from that read.
    let results
    try {
      results = await env.DB.batch([
        stillWaitingGuard(env.DB, gameId),
        env.DB.prepare('DELETE FROM game_players WHERE game_id = ? AND user_id = ?').bind(gameId, userId),
        reassignAdminStatement(env.DB, gameId),
        endIfNoPlayingHumanStatement(env.DB, gameId),
      ])
    } catch (e) {
      if (!(await isWaiting(env.DB, gameId))) throw new ConflictError()
      throw e
    }
    const ended = results[3].meta.changes > 0

    if (ended) return json({ left: true, ended: true })
    return json({ left: true, ended: false, player_count: remaining.length })
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    if (e instanceof ConflictError) return err(e.message, 409)
    console.error(e)
    return err(e.message, 500)
  }
}
