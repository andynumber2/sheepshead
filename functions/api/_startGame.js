import { dealHand } from '../../shared/gameEngine.js'
import { processBotTurns } from './_botHelpers.js'
import { loadGameState, commitGame } from './_gameWrites.js'

// Starts a game whose five seats are all filled, or resumes one that paused
// after a hand because a human left. A game with no game_state row gets hand 1
// at dealer seat 0. A game whose state has phase 'paused' gets the next hand,
// the next dealer, and the doubled multiplier it paused with.
// Returns the state that was stored (bots have already played their turns).
export async function startGame(DB, gameId, game) {
  const { results: seats } = await DB.prepare(
    'SELECT user_id FROM game_players WHERE game_id = ? ORDER BY seat'
  ).bind(gameId).all()
  const playerIds = seats.map(p => String(p.user_id))
  const settings = JSON.parse(game.settings_json)

  const loaded = await loadGameState(DB, gameId)
  const paused = loaded && loaded.state.phase === 'paused' ? loaded.state : null

  let handNumber = 1
  let dealerSeat = 0
  let multiplier = 1
  if (paused) {
    handNumber = paused.handNumber + 1
    dealerSeat = (paused.dealerSeat + 1) % 5
    multiplier = settings.doubler_multiplier ?? 1
  }

  const dealt = dealHand(playerIds, dealerSeat, handNumber, multiplier, { johnnyBlitz: !!settings.johnny_blitz })
  dealt.reveal_partner = settings.reveal_partner
  dealt.double_on_bump = settings.double_on_bump
  if (paused) {
    dealt.log = paused.log
    dealt.lastTrick = paused.lastTrick
  }
  const { rewindHistory: _dropped, ...dealtToStore } = dealt

  // Bots run on top of the dealt state; their writes join the start batch so
  // the game starts with its final state and nothing can interleave.
  const statements = [
    DB.prepare("UPDATE games SET status = 'active', current_hand = ? WHERE id = ?")
      .bind(handNumber, gameId),
    DB.prepare('INSERT INTO hands (game_id, hand_number) VALUES (?, ?)')
      .bind(gameId, handNumber),
    DB.prepare(
      'INSERT INTO hand_actions (game_id, hand_number, seq, type, user_id, payload_json) VALUES (?, ?, 0, ?, NULL, ?)'
    ).bind(gameId, handNumber, 'deal', JSON.stringify(dealtToStore)),
    DB.prepare(
      `INSERT INTO hand_players (game_id, hand_number, seat, user_id)
       SELECT ?, ?, seat, user_id FROM game_players WHERE game_id = ?`
    ).bind(gameId, handNumber, gameId),
  ]

  const state = await processBotTurns(dealtToStore, gameId, DB, game, statements)
  const { rewindHistory: _final, ...stateToStore } = state

  if (paused) {
    await commitGame(DB, gameId, loaded.version, stateToStore, statements)
  } else {
    await DB.batch([
      DB.prepare("INSERT INTO game_state (game_id, state_json, updated_at) VALUES (?, ?, datetime('now'))")
        .bind(gameId, JSON.stringify(stateToStore)),
      ...statements,
      DB.prepare("UPDATE games SET updated_at = datetime('now') WHERE id = ?").bind(gameId),
    ])
  }
  return stateToStore
}
