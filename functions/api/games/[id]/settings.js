import { json, err, requireUser, AuthError } from '../../_helpers.js'
import { formatSettingsSummary } from '../../../../shared/settingsSummary.js'
import { readSettings } from '../../../../shared/gameSettings.js'
import { loadGameState, commitGame, ConflictError } from '../../_gameWrites.js'

const MAX_TRIES = 3

// Boolean settings the game admin may change.
const EDITABLE_BOOLEANS = ['reveal_partner', 'double_on_bump', 'johnny_blitz', 'misdeal', 'brent_rule']

export async function onRequestPatch({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = params.id
    const userId = user.user_id

    const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first()
    if (!game) return err('Game not found.', 404)
    if (game.status === 'complete') return err('Game is already complete.')
    if (game.admin_user_id !== userId) return err('Only the game admin can change settings.', 403)

    let body
    try { body = await request.json() } catch { return err('Invalid JSON.') }

    const fields = body ?? {}
    const { no_pick_variant, log_change } = fields

    if (no_pick_variant !== undefined && !['leasters', 'doublers', 'schwanzers'].includes(no_pick_variant)) {
      return err('no_pick_variant must be "leasters", "doublers", or "schwanzers".')
    }
    for (const key of EDITABLE_BOOLEANS) {
      if (fields[key] !== undefined && typeof fields[key] !== 'boolean') {
        return err(`${key} must be a boolean.`)
      }
    }
    if (log_change !== undefined && typeof log_change !== 'boolean') {
      return err('log_change must be a boolean.')
    }

    // Build json_set args for the fields that were provided
    let jsonSetExpr = 'settings_json'
    const bindings = []
    // Note: use json(?) with 'true'/'false' strings to ensure SQLite stores proper
    // JSON booleans rather than integers (D1 binds JS true as SQLite 1 otherwise).
    if (no_pick_variant !== undefined) {
      jsonSetExpr = `json_set(${jsonSetExpr}, '$.no_pick_variant', ?)`
      bindings.push(no_pick_variant)
    }
    for (const key of EDITABLE_BOOLEANS) {
      if (fields[key] !== undefined) {
        jsonSetExpr = `json_set(${jsonSetExpr}, '$.${key}', json(?))`
        bindings.push(String(fields[key]))
      }
    }

    if (bindings.length === 0 && log_change !== true) {
      return err('No settings to update.')
    }

    if (bindings.length > 0) {
      bindings.push(gameId)
      await env.DB.prepare(
        `UPDATE games SET settings_json = ${jsonSetExpr}, updated_at = datetime('now') WHERE id = ?`
      ).bind(...bindings).run()
    }

    const updated = await env.DB.prepare('SELECT settings_json FROM games WHERE id = ?').bind(gameId).first()
    const settings = readSettings(JSON.parse(updated.settings_json))

    if (log_change === true) {
      const line = `Next Hand: ${formatSettingsSummary(settings)}`
      let logged = false
      for (let attemptNumber = 1; attemptNumber <= MAX_TRIES && !logged; attemptNumber++) {
        const loaded = await loadGameState(env.DB, gameId)
        if (!loaded) {
          logged = true
          continue
        }
        const state = { ...loaded.state, log: [...(loaded.state.log ?? []), line] }
        try {
          await commitGame(env.DB, gameId, loaded.version, state, [])
          logged = true
        } catch (e) {
          if (!(e instanceof ConflictError)) throw e
        }
      }
      if (!logged) {
        // The settings themselves are already saved; only the log line was lost.
        return err('The game changed. Please try again.', 409)
      }
    }

    return json({ ok: true, settings })
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    return err(e.message, 500)
  }
}
