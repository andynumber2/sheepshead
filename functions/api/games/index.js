import { json, err, requireUser, renewLogin, AuthError } from '../_helpers.js'
import { startGame } from '../_startGame.js'
import { sweepStaleGames } from '../_seats.js'
import { readSettings } from '../../../shared/gameSettings.js'

export async function onRequest({ request, env }) {
  try {
    if (request.method === 'GET') return await listGames({ request, env })
    if (request.method === 'POST') return await createGame({ request, env })
    return err('Method not allowed.', 405)
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    return err(e.message, 500)
  }
}

async function listGames({ request, env }) {
  const user = await requireUser(request, env.DB)
  await sweepStaleGames(env.DB)

  const { results } = await env.DB.prepare(`
    SELECT g.id, g.name, g.status, g.settings_json,
           u.username as created_by_username,
           g.created_by,
           g.admin_user_id,
           COUNT(gp.id) as player_count,
           MAX(CASE WHEN gp.user_id = ?1 AND gp.stand_in IS NULL THEN 1 ELSE 0 END) as is_member,
           MAX(CASE WHEN gp.user_id = ?1 AND gp.stand_in = 'replaced' THEN 1 ELSE 0 END) as my_seat_replaced
    FROM games g
    JOIN users u ON u.id = g.created_by
    LEFT JOIN game_players gp ON gp.game_id = g.id
    WHERE g.status IN ('waiting', 'active')
    GROUP BY g.id
    ORDER BY g.created_at DESC
    LIMIT 50
  `).bind(user.user_id).all()

  const list = results.map(g => {
    const settings = readSettings(JSON.parse(g.settings_json))
    return {
      id:                   g.id,
      name:                 g.name,
      status:               g.status,
      created_by:           g.created_by,
      created_by_username:  g.created_by_username,
      player_count:         g.player_count,
      is_member:            g.is_member === 1,
      my_seat_replaced:     g.my_seat_replaced === 1,
      is_admin:             g.admin_user_id === user.user_id,
      admin_user_id:        g.admin_user_id,
      settings,
    }
  })
  return renewLogin(json(list), request, env.DB, user)
}

async function createGame({ request, env }) {
  const user = await requireUser(request, env.DB)

  let body
  try { body = await request.json() } catch { return err('Invalid JSON.') }

  // Block if user is already in a game
  const existingGame = await env.DB.prepare(`
    SELECT g.id, g.name FROM game_players gp
    JOIN games g ON g.id = gp.game_id
    WHERE gp.user_id = ? AND g.status IN ('waiting', 'active') AND gp.stand_in IS NULL
    LIMIT 1
  `).bind(user.user_id).first()
  if (existingGame) {
    return err(`You are already in a game ("${existingGame.name}"). Leave it before creating a new one.`, 409)
  }

  // Enforce active game limit (admins are exempt)
  if (!user.is_admin) {
    const limitRow = await env.DB.prepare("SELECT value FROM config WHERE key = 'max_active_games'").first()
    const limit = parseInt(limitRow?.value ?? '5', 10)
    const countRow = await env.DB.prepare(
      "SELECT COUNT(*) as count FROM games WHERE status IN ('waiting', 'active')"
    ).first()
    if (countRow.count >= limit) {
      return err(`The game limit of ${limit} has been reached. Please wait for a game to finish.`, 409)
    }
  }

  const name            = body?.name?.trim() || `${user.username}'s game`
  const bodySettings    = body?.settings ?? {}
  const VALID_VARIANTS  = ['leasters', 'doublers', 'schwanzers']
  const noPickVariant   = VALID_VARIANTS.includes(bodySettings.no_pick_variant) ? bodySettings.no_pick_variant : 'doublers'
  const revealPartner   = typeof bodySettings.reveal_partner === 'boolean' ? bodySettings.reveal_partner : false
  const doubleOnBump    = typeof bodySettings.double_on_bump  === 'boolean' ? bodySettings.double_on_bump  : true
  const johnnyBlitz     = typeof bodySettings.johnny_blitz    === 'boolean' ? bodySettings.johnny_blitz    : false
  const misdeal         = typeof bodySettings.misdeal         === 'boolean' ? bodySettings.misdeal         : true
  const brentRule       = typeof bodySettings.brent_rule      === 'boolean' ? bodySettings.brent_rule      : true
  const testMode        = !!(bodySettings.is_test_mode && user.is_admin)

  if (testMode) {
    const existingTest = await env.DB.prepare(
      "SELECT id FROM games WHERE json_extract(settings_json, '$.is_test_mode') = 1 AND status IN ('waiting', 'active') LIMIT 1"
    ).first()
    if (existingTest) return err('A test mode game is already active. Only one test game can exist at a time.', 409)
  }

  const settings = { no_pick_variant: noPickVariant, doubler_multiplier: 1, is_test_mode: testMode, reveal_partner: revealPartner, double_on_bump: doubleOnBump, johnny_blitz: johnnyBlitz, misdeal, brent_rule: brentRule }

  const result = await env.DB.prepare(
    'INSERT INTO games (name, settings_json, created_by, admin_user_id) VALUES (?, ?, ?, ?)'
  ).bind(name, JSON.stringify(settings), user.user_id, user.user_id).run()

  const gameId = result.meta.last_row_id

  // Creator joins as seat 0
  await env.DB.prepare(
    "INSERT INTO game_players (game_id, user_id, seat, last_seen_at) VALUES (?, ?, ?, datetime('now'))"
  ).bind(gameId, user.user_id, 0).run()

  if (testMode) {
    // Auto-join test bot accounts as seats 1-4
    const { results: bots } = await env.DB.prepare(
      "SELECT id FROM users WHERE is_bot = 1 AND bot_type = 'test' ORDER BY username LIMIT 4"
    ).all()
    if (bots.length < 4) return err('Not enough test bot accounts found. Run migrations to seed test bots.', 500)

    const botSeats = bots.map((bot, i) => ({ userId: bot.id, seat: i + 1, isBot: true, botType: 'test' }))

    // startGame seats the bots in the same write that starts the game, so a
    // failed start leaves the admin alone in the waiting game.
    const newGame = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first()
    await startGame(env.DB, gameId, newGame, botSeats)

    return json({ id: gameId, name, settings, started: true }, 201)
  }

  return json({ id: gameId, name, settings, player_count: 1 }, 201)
}
