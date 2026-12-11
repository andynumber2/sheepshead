// Seat helpers shared by the leave, presence, and action handlers.

// Reads the seats of a game. seatOverrides is a Map<string userId, { stand_in?, leave_after_hand? }>
// applied over the stored rows, so a request can see changes it has queued but not committed.
export async function loadSeats(DB, gameId, seatOverrides = new Map()) {
  const { results } = await DB.prepare(
    `SELECT gp.user_id, gp.seat, gp.stand_in, gp.leave_after_hand, gp.joined_at, u.is_bot, u.bot_type
     FROM game_players gp
     JOIN users u ON u.id = gp.user_id
     WHERE gp.game_id = ?
     ORDER BY gp.seat`
  ).bind(gameId).all()
  return results.map(row => {
    const user_id = String(row.user_id)
    const override = seatOverrides.get(user_id) || {}
    const stand_in = override.stand_in !== undefined ? override.stand_in : row.stand_in
    const leave_after_hand = override.leave_after_hand !== undefined
      ? override.leave_after_hand
      : !!row.leave_after_hand
    return {
      user_id,
      seat: row.seat,
      is_bot: !!row.is_bot,
      bot_type: row.bot_type,
      stand_in: stand_in === undefined ? null : stand_in,
      leave_after_hand,
      joined_at: row.joined_at,
    }
  })
}

export function isPlayingHuman(seat) {
  return !seat.is_bot && seat.stand_in === null
}

export function isBotDriven(seat) {
  return seat.bot_type === 'play' || seat.stand_in !== null
}

// One UPDATE: if the current admin is not a seated playing human, hand the role to the
// seated playing human who joined earliest (tie: lowest game_players.id), or NULL.
// Push it after the seat writes in the batch so it sees them.
export function reassignAdminStatement(DB, gameId) {
  return DB.prepare(
    `UPDATE games SET admin_user_id = (
       SELECT gp.user_id FROM game_players gp
       JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ?1 AND u.is_bot = 0 AND gp.stand_in IS NULL
       ORDER BY gp.joined_at ASC, gp.id ASC LIMIT 1)
     WHERE id = ?1 AND (admin_user_id IS NULL OR admin_user_id NOT IN (
       SELECT gp.user_id FROM game_players gp
       JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ?1 AND u.is_bot = 0 AND gp.stand_in IS NULL))`
  ).bind(gameId)
}

export function endGameStatement(DB, gameId) {
  return DB.prepare(
    "UPDATE games SET status = 'complete', updated_at = datetime('now') WHERE id = ?"
  ).bind(gameId)
}
