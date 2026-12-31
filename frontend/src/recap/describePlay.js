import { UNDER_CARD_ID } from '../lib/cards.js'

const BLITZ_LABELS = { black: 'Black', red: 'Red', johnny: 'Johnny' }
const PLAIN = {
  pick: 'picked', pass: 'passed', call_ace: 'called ace', call_ten: 'called ten', call_king: 'called king',
  call_ace_under: 'called ace and placed a card under', go_alone: 'is going alone', crack: 'cracked', recrack: 'recracked', bury: 'buried', play_card: 'played',
}

// A few words for one step of a hand.
export function describePlay(action, players) {
  if (!action) return 'at start'
  if (action.type === 'deal') return 'dealt'
  if (action.type === 'setup_leaster' || action.type === 'schwanzer_score') return 'everyone passed'
  const id = String(action.user_id)
  const name = players.find(p => p.userId === id)?.username ?? id
  if (action.type === 'blitz') {
    const payload = action.payload_json ? JSON.parse(action.payload_json) : null
    const label = BLITZ_LABELS[payload?.type]
    if (!label) return `${name} blitzed`
    return `${name} ${label} Blitzed`
  }
  if (action.type === 'play_card' && action.payload_json && JSON.parse(action.payload_json).cardId === UNDER_CARD_ID) return `${name} played the under card`
  if (PLAIN[action.type]) return `${name} ${PLAIN[action.type]}`
  return action.type
}
