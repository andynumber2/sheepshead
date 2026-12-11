// ─── Game write helpers ──────────────────────────────────────────────────────
// All writes to a game go through one D1 batch. The first statement of the
// batch is a version guard on game_state: if another request saved state after
// this request read it, the guard sets the NOT NULL version column to NULL, the
// batch fails, and D1 rolls the whole batch back.

export class ConflictError extends Error {
  constructor(message = 'The game changed. Please try again.') {
    super(message)
    this.name = 'ConflictError'
  }
}

// Reads the state and its version in one SELECT so they always match.
export async function loadGameState(DB, gameId) {
  const row = await DB.prepare(
    'SELECT state_json, version FROM game_state WHERE game_id = ?'
  ).bind(gameId).first()
  if (!row) return null
  return { state: JSON.parse(row.state_json), version: row.version }
}

// Builds an INSERT for hand_actions. seq is computed inside the INSERT so that
// it is evaluated in order within the batch, never from a stale read.
export function actionInsert(DB, gameId, handNumber, type, userId, payload) {
  return DB.prepare(
    `INSERT INTO hand_actions (game_id, hand_number, seq, type, user_id, payload_json)
     SELECT ?, ?, COALESCE(MAX(seq), -1) + 1, ?, ?, ?
       FROM hand_actions WHERE game_id = ? AND hand_number = ?`
  ).bind(
    gameId, handNumber, type,
    userId ? Number(userId) : null,
    payload ? JSON.stringify(payload) : null,
    gameId, handNumber
  )
}

// Saves `state` and runs `statements` in one atomic batch, guarded by `version`.
// Throws ConflictError if the state changed since `version` was read. Any other
// failure is rethrown unchanged.
export async function commitGame(DB, gameId, version, state, statements) {
  const { rewindHistory: _dropped, ...stateToStore } = state

  const guard = DB.prepare(
    `UPDATE game_state
        SET state_json = ?, updated_at = datetime('now'),
            version = CASE WHEN version = ? THEN version + 1 ELSE NULL END
      WHERE game_id = ?`
  ).bind(JSON.stringify(stateToStore), version, gameId)
  const touch = DB.prepare(
    "UPDATE games SET updated_at = datetime('now') WHERE id = ?"
  ).bind(gameId)

  try {
    await DB.batch([guard, ...statements, touch])
  } catch (e) {
    const row = await DB.prepare(
      'SELECT version FROM game_state WHERE game_id = ?'
    ).bind(gameId).first()
    if (row && row.version !== version) throw new ConflictError()
    throw e
  }
}
