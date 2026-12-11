import { json, err, requireUser, AuthError } from '../../_helpers.js'

// Hands the game admin role to another seated human.
export async function onRequestPost({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = params.id

    const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first()
    if (!game) return err('Game not found.', 404)
    if (game.admin_user_id !== user.user_id) return err('Only the game admin can hand over the role.', 403)
    if (game.status === 'complete') return err('Game is already complete.')

    let body
    try { body = await request.json() } catch { return err('Invalid JSON.') }
    const targetId = body?.user_id
    if (!Number.isInteger(targetId)) return err('user_id is required.')

    const target = await env.DB.prepare(
      `SELECT gp.user_id FROM game_players gp
       JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ? AND gp.user_id = ? AND u.is_bot = 0 AND gp.stand_in IS NULL`
    ).bind(gameId, targetId).first()
    if (!target) return err('The new admin must be a human seated in this game.')

    await env.DB.prepare('UPDATE games SET admin_user_id = ? WHERE id = ?').bind(targetId, gameId).run()
    return json({ ok: true })
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    return err(e.message, 500)
  }
}
