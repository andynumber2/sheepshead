import { dealHand, playerMarker } from '../../shared/gameEngine.js'
import { readSettings } from '../../shared/gameSettings.js'

// How long the table looks at a misdeal before anyone may deal again.
export const MISDEAL_WAIT_MS = 10000

// Deals a hand with the game's settings. Every deal goes through here, so the
// options reach the state the same way for the first hand, later hands, and a
// resumed game. `log` and `lastTrick` carry over from the previous hand.
// On a misdeal, records when a redeal is allowed (the engine does not read the
// clock) and names the player in the log.
export function dealForGame(playerIds, dealerSeat, handNumber, multiplier, rawSettings, { log = [], lastTrick = [], now = Date.now() } = {}) {
  const settings = readSettings(rawSettings)
  const state = dealHand(playerIds, dealerSeat, handNumber, multiplier, {
    johnnyBlitz: settings.johnny_blitz,
    misdeal: settings.misdeal,
  })
  state.reveal_partner = settings.reveal_partner
  state.double_on_bump = settings.double_on_bump
  state.brent_rule = settings.brent_rule
  state.log = [...log]
  state.lastTrick = lastTrick

  if (state.misdeal) {
    state.misdeal.redealAt = now + MISDEAL_WAIT_MS
    state.log.push(`Misdeal: ${playerMarker(state.misdeal.userId)} has no face, no ace, no trump, no points.`)
  }
  return state
}
