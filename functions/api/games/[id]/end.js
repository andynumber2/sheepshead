import { json, err, requireUser, AuthError } from '../../_helpers.js'
import { endGameStatement } from '../../_seats.js'

// Ends a game for everyone. Caller must be the game admin or a site admin.
export async function onRequestPost({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = params.id

    const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first()
    if (!game) return err('Game not found.', 404)
    const allowed = game.admin_user_id === user.user_id || !!user.is_admin
    if (!allowed) return err('Only the game admin can end the game.', 403)
    if (game.status === 'complete') return err('Game is already complete.')

    // Bumping the version makes any action already in flight fail its guard,
    // retry, and find the game no longer active.
    await env.DB.batch([
      endGameStatement(env.DB, gameId),
      env.DB.prepare('UPDATE game_state SET version = version + 1 WHERE game_id = ?').bind(gameId),
    ])
    return json({ ok: true })
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    return err(e.message, 500)
  }
}
