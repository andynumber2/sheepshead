import { json, err, requireUser, getDayScoreRange, getScoreTimezone, AuthError } from '../../_helpers.js'
import { MAX_FEEDBACK_LENGTH, MAX_FEEDBACK_PER_USER_PER_DAY, MAX_FEEDBACK_PER_DAY } from '../../../../shared/feedback.js'

const DAY_SECONDS = 24 * 60 * 60

// Stores a message from someone at the table, with the place in the game it is about.
// `hand_number` is the hand on the sender's screen, which can be behind the live game.
// `seconds_ago` is how long ago they started writing: the game goes on while they type.
export async function onRequestPost({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = Number(params.id)

    let body
    try { body = await request.json() } catch { return err('Invalid JSON.') }

    if (typeof body?.message !== 'string') return err('Write a message first.')
    const message = body.message.trim()
    if (!message) return err('Write a message first.')
    if (message.length > MAX_FEEDBACK_LENGTH) {
      return err(`Your message is too long. The limit is ${MAX_FEEDBACK_LENGTH} characters.`)
    }

    const handNumber = body.hand_number
    if (!Number.isInteger(handNumber)) return err('hand_number must be a whole number.')
    const secondsAgo = body.seconds_ago ?? 0
    if (!Number.isInteger(secondsAgo) || secondsAgo < 0) return err('seconds_ago must be a whole number, 0 or more.')

    const place = await env.DB.prepare(
      `SELECT COUNT(*) AS actions, MAX(CASE WHEN created_at <= datetime('now', ?) THEN seq END) AS seq
         FROM hand_actions WHERE game_id = ? AND hand_number = ?`
    ).bind(`-${Math.min(secondsAgo, DAY_SECONDS)} seconds`, gameId, handNumber).first()
    if (place.actions === 0) return err('Hand not found.', 404)

    // Counting inside the INSERT keeps two requests at once from both passing a limit.
    const [dayStart] = getDayScoreRange(await getScoreTimezone(env.DB))
    const sentToday = 'SELECT COUNT(*) FROM feedback WHERE created_at >= ?'
    const saved = await env.DB.prepare(
      `INSERT INTO feedback (user_id, game_id, hand_number, seq, message, screen, browser, build)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?
        WHERE (${sentToday} AND user_id = ?) < ? AND (${sentToday}) < ?`
    ).bind(
      user.user_id, gameId, handNumber, place.seq, message,
      shortText(body.screen, 20), shortText(request.headers.get('User-Agent'), 300), shortText(body.build, 40),
      dayStart, user.user_id, MAX_FEEDBACK_PER_USER_PER_DAY,
      dayStart, MAX_FEEDBACK_PER_DAY,
    ).run()
    if (saved.meta.changes > 0) return json({ ok: true }, 201)

    const mine = await env.DB.prepare(`${sentToday} AND user_id = ?`).bind(dayStart, user.user_id).first('COUNT(*)')
    if (mine >= MAX_FEEDBACK_PER_USER_PER_DAY) {
      return err(`You have sent ${MAX_FEEDBACK_PER_USER_PER_DAY} messages today. Please try again tomorrow.`, 429)
    }
    return err('We have received too much feedback today. Please try again tomorrow.', 429)
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    console.error(e)
    return err('Your feedback could not be sent. Please try again.', 500)
  }
}

// Details that help but are not required: anything that is not text is left out.
function shortText(value, limit) {
  if (typeof value !== 'string') return null
  return value.slice(0, limit)
}
