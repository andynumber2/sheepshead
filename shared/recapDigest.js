import { replayActions } from './actionReplay.js'
import { cardPoints, UNDER_CARD_ID } from './gameEngine.js'
import { buildHandResult } from './handResult.js'

/**
 * Builds a recap digest for a single hand from its action log.
 *
 * @param {Array} actions - hand_actions rows ordered by seq, first row must be type='deal'
 * @param {Array} players - [{ userId, username, seat, isBot }] all 5 seats
 * @param {Object} scoreEventsByUser - { [userId]: scoreDelta }
 * @param {string|null} [storedVariant] - hands.variant; detection runs only when null or undefined
 * @returns {Object} digest - see spec for shape
 */
export function buildHandDigest(actions, players, scoreEventsByUser, storedVariant) {
  if (actions.length === 0) throw new Error('buildHandDigest: no actions')
  const finalState = replayActions(actions)

  const dealPayload = JSON.parse(actions[0].payload_json)
  const dealt = {}
  for (const [uid, hand] of Object.entries(dealPayload.hands)) {
    dealt[uid] = hand.map(c => c.id)
  }
  const initialBlind = dealPayload.blind.map(c => c.id)

  const variant = storedVariant ?? detectVariant(actions, finalState)

  // Primary path: the bury action's cardIds is the production source of truth.
  // Fallback reads finalState.buried for synthetic state-only fixtures that skip
  // the bury action — inert in production since a normal hand always has one.
  const buryAction = actions.find(a => a.type === 'bury')
  const pickerBuried = buryAction
    ? JSON.parse(buryAction.payload_json).cardIds
    : (finalState.buried ?? []).map(c => c.id)

  const calledCard =
    finalState.calledAce?.aceId ??
    finalState.calledTen?.tenId ??
    finalState.calledKing?.kingId ??
    null

  let partnerRevealedOnTrick = null
  if (finalState.partner && calledCard) {
    for (let i = 0; i < finalState.tricks.length; i++) {
      const played = finalState.tricks[i].plays.find(
        p => p.userId === finalState.partner && p.card.id === calledCard
      )
      if (played) { partnerRevealedOnTrick = i + 1; break }
    }
  }

  // The under card is logged under a name that does not say which card it is.
  const realId = id => (id === UNDER_CARD_ID ? finalState.underCard.id : id)
  const playSeqByUserCard = new Map()
  for (const a of actions) {
    if (a.type !== 'play_card') continue
    const { cardId } = JSON.parse(a.payload_json)
    playSeqByUserCard.set(`${a.user_id}:${realId(cardId)}`, a.seq)
  }

  const tricks = finalState.tricks.map((t, idx) => {
    const plays = t.plays.map(p => ({
      userId: p.userId,
      card: p.card.id,
      seq: playSeqByUserCard.get(`${p.userId}:${p.card.id}`) ?? null,
      ...(p.faceDown && { under: true }),
    }))
    return {
      trickNumber: idx + 1,
      leaderUserId: t.leader,
      plays,
      winnerUserId: t.winner,
      cardPoints: t.plays.reduce((s, p) => s + cardPoints(p.card), 0),
    }
  })

  const cardPointsByUser = {}
  for (const p of players) cardPointsByUser[p.userId] = 0
  for (const t of finalState.tricks) {
    const pts = t.plays.reduce((s, p) => s + cardPoints(p.card), 0)
    cardPointsByUser[t.winner] = (cardPointsByUser[t.winner] ?? 0) + pts
  }
  if (finalState.picker && finalState.buried) {
    for (const c of finalState.buried) {
      cardPointsByUser[finalState.picker] += cardPoints(c)
    }
  }

  const scores = players.map(p => ({
    userId: p.userId,
    cardPoints: cardPointsByUser[p.userId] ?? 0,
    scoreDelta: scoreEventsByUser[p.userId] ?? 0,
  }))

  return {
    gameId: null,
    handNumber: dealPayload.handNumber,
    variant,
    callMode: finalState.callMode ?? null,
    startedAt: null,
    completedAt: null,
    players,
    dealt,
    blind: BLIND_VARIANTS.has(variant) ? initialBlind : null,
    picker: finalState.picker ? { userId: finalState.picker } : null,
    partner: finalState.partner
      ? { userId: finalState.partner, revealedOnTrick: partnerRevealedOnTrick }
      : null,
    calledCard,
    misdeal: misdealOf(variant, dealPayload),
    pickerBuried: variant === 'normal' ? pickerBuried : null,
    tricks,
    scores,
    result: buildHandResult(variant, finalState),
  }
}

// Variants whose recap shows the blind: a normal hand (picked up), a misdeal
// (set aside before the hand was dealt again), and a schwanzer (never picked up,
// but it shows what a picker would have gotten).
const BLIND_VARIANTS = new Set(['normal', 'misdeal', 'schwanzer'])

// A misdealt hand's only action is the deal, whose payload names the player
// with no face, no ace, no trump, no points.
function misdealOf(variant, dealPayload) {
  if (variant !== 'misdeal') return null
  return { userId: dealPayload.misdeal.userId }
}

function detectVariant(actions, finalState) {
  if (actions.some(a => a.type === 'schwanzer_score')) return 'schwanzer'
  if (finalState.isLeaster) return 'leaster'
  return 'normal'
}
