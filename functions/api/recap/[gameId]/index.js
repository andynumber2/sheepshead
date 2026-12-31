import { json, err, requireUser, AuthError } from '../../_helpers.js'
import { buildHandDigest } from '../../../../shared/recapDigest.js'

const PAGE_SIZE = 20

// Lists a game's finished hands, newest first, each with its result and no
// cards. `?before=N` returns the hands before hand N; `more` says whether
// older ones remain. Like a single recap, any signed-in user may read it.
export async function onRequestGet({ request, env, params }) {
  try {
    await requireUser(request, env.DB)

    const gameId = Number(params.gameId)
    const beforeParam = new URL(request.url).searchParams.get('before')
    const before = Number(beforeParam ?? Number.MAX_SAFE_INTEGER)
    if (!Number.isFinite(gameId) || !Number.isFinite(before)) return err('Invalid gameId or hand number.', 400)

    // One extra row tells whether an older hand remains.
    const { results: rows } = await env.DB.prepare(
      `SELECT hand_number, variant, completed_at FROM hands
       WHERE game_id = ? AND completed_at IS NOT NULL AND hand_number < ?
       ORDER BY hand_number DESC LIMIT ?`
    ).bind(gameId, before, PAGE_SIZE + 1).all()
    const more = rows.length > PAGE_SIZE
    const page = rows.slice(0, PAGE_SIZE)
    if (page.length === 0) return json({ hands: [], more: false })

    const range = [gameId, page[page.length - 1].hand_number, page[0].hand_number]
    // The stored deal repeats the whole game's log. It is not needed here and
    // would be copied on every replayed action, so it is left in the database.
    const [actions, players] = await env.DB.batch([
      env.DB.prepare(
        `SELECT hand_number, seq, type, user_id,
                CASE WHEN type = 'deal' THEN json_set(payload_json, '$.log', json('[]')) ELSE payload_json END AS payload_json
         FROM hand_actions WHERE game_id = ? AND hand_number BETWEEN ? AND ? ORDER BY hand_number, seq`
      ).bind(...range),
      env.DB.prepare(
        `SELECT hp.hand_number, hp.user_id, hp.seat, u.username, u.is_bot
         FROM hand_players hp JOIN users u ON u.id = hp.user_id
         WHERE hp.game_id = ? AND hp.hand_number BETWEEN ? AND ? ORDER BY hp.seat`
      ).bind(...range),
    ])

    const hands = page.map(row => {
      const seated = players.results.filter(p => p.hand_number === row.hand_number).map(p => ({
        userId: String(p.user_id), username: p.username, seat: p.seat, isBot: !!p.is_bot,
      }))
      return {
        handNumber: row.hand_number,
        variant: row.variant,
        completedAt: row.completed_at,
        players: seated,
        result: resultOf(actions.results.filter(a => a.hand_number === row.hand_number), seated, row),
      }
    })
    return json({ hands, more })
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    console.error(e)
    return err('Failed to load hand history.', 500)
  }
}

// One hand that cannot be replayed must not hide the rest of the list.
function resultOf(actions, players, row) {
  try {
    return buildHandDigest(actions, players, {}, row.variant).result
  } catch (e) {
    console.error(`Hand ${row.hand_number} could not be replayed:`, e)
    return null
  }
}
