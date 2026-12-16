import { json, err, requireUser, AuthError } from '../../_helpers.js'
import { startGame } from '../../_startGame.js'
import { ConflictError } from '../../_gameWrites.js'
import { seatsChanged, stillWaitingGuard, isWaiting } from '../../_seats.js'

export async function onRequestPost({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = params.id

    const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first()
    if (!game) return err('Game not found.', 404)
    if (game.status !== 'waiting') return err('Game is not open for joining.')

    const existingGame = await env.DB.prepare(`
      SELECT g.id, g.name FROM game_players gp
      JOIN games g ON g.id = gp.game_id
      WHERE gp.user_id = ? AND g.status IN ('waiting', 'active') AND gp.stand_in IS NULL
      LIMIT 1
    `).bind(user.user_id).first()
    if (existingGame) {
      return err(`You are already in a game ("${existingGame.name}"). Leave it before joining another.`, 409)
    }

    const { results: players } = await env.DB.prepare(
      'SELECT seat, user_id FROM game_players WHERE game_id = ? ORDER BY seat'
    ).bind(gameId).all()

    if (players.length >= 5) return err('Game is full.')

    const takenSeats = new Set(players.map(p => p.seat))
    let seat = 0
    while (takenSeats.has(seat)) seat++

    const newCount = players.length + 1

    // The last seat is inserted by startGame in the same write that starts the game.
    if (newCount === 5) {
      await startGame(env.DB, gameId, game, [{ userId: user.user_id, seat, isBot: false, botType: null }])
      return json({ joined: true, started: true })
    }

    // The guard rolls the join back if the game started or ended since it was read.
    try {
      await env.DB.batch([
        stillWaitingGuard(env.DB, gameId),
        env.DB.prepare(
          "INSERT INTO game_players (game_id, user_id, seat, last_seen_at) VALUES (?, ?, ?, datetime('now'))"
        ).bind(gameId, user.user_id, seat),
        env.DB.prepare("UPDATE games SET updated_at = datetime('now') WHERE id = ?").bind(gameId),
      ])
    } catch (e) {
      if (!(await isWaiting(env.DB, gameId))) throw new ConflictError()
      if (await seatsChanged(env.DB, gameId, players)) throw new ConflictError()
      throw e
    }

    return json({ joined: true, started: false, player_count: newCount })
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    if (e instanceof ConflictError) return err(e.message, 409)
    console.error(e)
    return err(e.message, 500)
  }
}
