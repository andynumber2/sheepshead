import { json, err, requireUser, AuthError } from '../../_helpers.js'
import { startGame } from '../../_startGame.js'
import { ConflictError } from '../../_gameWrites.js'
import { getAvailablePlayBots } from '../../_botHelpers.js'

export async function onRequestPost({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = params.id

    const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first()
    if (!game) return err('Game not found.', 404)
    if (game.status !== 'waiting') return err('Game is not open for joining.')

    const membership = await env.DB.prepare(
      'SELECT id FROM game_players WHERE game_id = ? AND user_id = ?'
    ).bind(gameId, user.user_id).first()
    if (!membership) return err('You are not in this game.', 403)

    const { results: currentPlayers } = await env.DB.prepare(
      'SELECT seat, user_id FROM game_players WHERE game_id = ? ORDER BY seat'
    ).bind(gameId).all()

    const emptyCount = 5 - currentPlayers.length
    if (emptyCount === 0) return err('Game is already full.')

    const bots = await getAvailablePlayBots(env.DB, emptyCount)
    const takenSeats = new Set(currentPlayers.map(p => p.seat))
    const newSeats = []
    let seatCursor = 0
    for (const bot of bots) {
      while (takenSeats.has(seatCursor)) seatCursor++
      newSeats.push({ userId: bot.id, seat: seatCursor, isBot: true, botType: 'play' })
      takenSeats.add(seatCursor)
      seatCursor++
    }

    // startGame inserts the bots in the same write that starts the game.
    await startGame(env.DB, gameId, game, newSeats)

    return json({ ok: true, started: true })
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    if (e instanceof ConflictError) return err(e.message, 409)
    console.error(e)
    return err(e.message, 500)
  }
}
