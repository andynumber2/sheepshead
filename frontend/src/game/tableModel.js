// Turns a game response into what the table draws. No rules live here: legality,
// who is winning, and points all come from the engine.
import { cardPoints, trickLeaderId } from '@shared/gameEngine.js'
import { cardLabel, UNDER_CARD_ID } from '../lib/cards.js'
import { words } from '../lib/wording.js'
import { currentTurnPlayer } from './turns.js'

const SEATS = 5

export const isBotSeat = player => player.bot_type === 'play' || !!player.is_bot || !!player.stand_in

// The five seats clockwise, the viewer's first. Someone with no seat sees seat
// 0 first. An open seat is null.
export function arrangeSeats(players, viewerId) {
  const seated = players.filter(p => p.seat !== null && p.seat !== undefined)
  const start = seated.find(p => String(p.user_id) === String(viewerId))?.seat ?? 0
  return Array.from({ length: SEATS }, (_, i) => seated.find(p => p.seat === (start + i) % SEATS) ?? null)
}

// The partner's own screen always shows their role. Everyone else, the picker
// included, sees it only once it is revealed and the game option allows it.
function showsPartner(state, uid, viewerId) {
  if (!state.partner || state.partner !== uid) return false
  if (uid === viewerId) return true
  return !!state.partnerRevealed && !!state.reveal_partner
}

export function seatMarks(state, player, { viewerId, adminUserId }) {
  const uid = String(player.user_id)
  const marks = []
  const add = (kind, label = words.marks[kind]) => marks.push({ kind, label })
  if (state) {
    if (state.picker === uid && state.goingAlone) add('alone')
    else if (state.picker === uid) add('picker')
    if (showsPartner(state, uid, viewerId)) add('partner')
    const blitz = (state.blitzes ?? []).find(b => b.userId === uid)
    if (state.picker === uid && blitz) add('blitz', words.blitzMark[blitz.type])
    if (state.phase === 'picking' && state.pickOrder.slice(0, state.pickIndex).includes(uid)) add('passed')
    if (state.pickOrder?.[SEATS - 1] === uid) add('dealer')
  }
  if (String(adminUserId) === uid) add('admin')
  if (player.can_be_replaced) add('away')
  return marks
}

export function stakesOf(state) {
  let crack = 'crack'
  if (state.crackState === 'recracked') crack = 'recrack'
  let blitz = 1
  if ((state.blitzes ?? []).length > 0) blitz = 2
  const reasons = [
    { kind: 'doubler', times: state.doublerMultiplier ?? 1 },
    { kind: crack, times: state.handCrackMultiplier ?? 1 },
    { kind: 'blitz', times: blitz },
  ].filter(r => r.times > 1)
  return { total: reasons.reduce((n, r) => n * r.times, 1), reasons }
}

export const calledCardId = state => state.calledAce?.aceId ?? state.calledTen?.tenId ?? state.calledKing?.kingId ?? null

// What the top corner says: { card, under } for a called card, { name, text } for a
// picker who plays alone, { text } for a Leaster, or null.
export function calledText(state, nameOf, viewerId = null) {
  const cardId = calledCardId(state)
  if (cardId) return { card: cardLabel(cardId), under: !!state.calledAce?.under }
  if (state.goingAlone) {
    if (state.picker === viewerId) return { name: words.you, text: words.areAlone }
    return { name: nameOf(state.picker), text: words.isAlone }
  }
  if (state.isLeaster) return { text: words.leaster }
  return null
}

// The trick on the table, or null when no cards are being played. `holding` is
// true while a finished trick is still shown.
export function trickNumber(state, holding = false) {
  if (state.phase !== 'playing') return null
  let n = state.tricks.length
  if (!holding) n += 1
  return Math.min(n, 6)
}

export function phaseText(state, holding) {
  const n = trickNumber(state, holding)
  if (n === null) return words[state.phase] ?? ''
  return words.trickOf(n)
}

// What a play looks like on the table. The under card stays face down for
// everyone, even for the players who may know what it is.
export const shownCard = play => {
  if (play.faceDown || play.card.hidden) return UNDER_CARD_ID
  return play.card.id
}

// The points in a trick, or null when a card in it is hidden from the viewer.
export function trickPoints(plays) {
  if (plays.some(p => p.card.hidden && !p.card.rank)) return null
  return plays.reduce((sum, p) => sum + cardPoints(p.card), 0)
}

/** Everything the table needs to draw its five seats. */
export function buildSeats({ players, state, viewerId, adminUserId, trick, turnUserId }) {
  const leader = trickLeaderId(trick, state ?? {})
  return arrangeSeats(players, viewerId).map((player, position) => {
    if (!player) return { position, key: `open-${position}`, open: true, name: null, bot: false, turn: false, marks: [], card: null, winning: false }
    const uid = String(player.user_id)
    const play = trick.find(p => p.userId === uid)
    return {
      position, key: uid, userId: uid, open: false,
      name: player.username,
      bot: isBotSeat(player),
      turn: uid === turnUserId,
      today: player.day_score ?? 0,
      lifetime: player.lifetime_score ?? 0,
      marks: seatMarks(state, player, { viewerId, adminUserId }),
      card: play ? shownCard(play) : null,
      winning: !!play && leader === uid,
    }
  })
}

// 'picker', 'alone', 'partner', or null, as it was known when the last trick
// ended: a partner who shows the called card in the trick after it is left out.
function roleInLastTrick(state, uid, viewerId) {
  if (state.picker === uid && state.goingAlone) return 'alone'
  if (state.picker === uid) return 'picker'
  if (!showsPartner(state, uid, viewerId)) return null
  const shownSince = state.currentTrick.some(p => p.card.id === calledCardId(state))
  if (shownSince && uid !== viewerId) return null
  return 'partner'
}

// The last finished trick of this hand, ready to show, or null.
export function lastTrickOf(state, players, viewerId) {
  const trick = state?.tricks?.[state.tricks.length - 1]
  if (!trick || trick.plays.length === 0) return null
  const nameOf = uid => players.find(p => String(p.user_id) === uid)?.username ?? uid
  const [lead] = trick.plays
  return {
    leaderName: nameOf(lead.userId),
    ledCardId: shownCard(lead),
    winnerId: trick.winner,
    winnerName: nameOf(trick.winner),
    cardId: shownCard(trick.plays.find(p => p.userId === trick.winner)),
    points: trickPoints(trick.plays),
    plays: trick.plays.map(p => ({ userId: p.userId, name: nameOf(p.userId), cardId: shownCard(p), role: roleInLastTrick(state, p.userId, viewerId) })),
  }
}

/**
 * Who is looking, and what they may do.
 *  viewerId - the seat they see as their own, or null for someone watching. A
 *             player who chose Leave now watches; one a bot covers keeps their seat.
 *  actorId  - the player this screen may act for now, or null. In a test game a
 *             site admin acts for whoever has the turn.
 */
export function viewerOf(game, user) {
  const myUserId = String(user.id)
  const me = game.players.find(p => String(p.user_id) === myUserId && p.seat !== null && p.seat !== undefined) ?? null
  const isTestAdmin = !!game.settings?.is_test_mode && !!user.is_admin
  const viewerId = me && me.stand_in !== 'left' ? myUserId : null
  const turnUserId = currentTurnPlayer(game.state)
  let actorId = null
  if (viewerId && !me.stand_in) actorId = myUserId
  if (isTestAdmin && turnUserId) actorId = turnUserId
  return { me, myUserId, viewerId, actorId, turnUserId, isTestAdmin, watching: viewerId === null, covered: me?.stand_in === 'replaced' }
}
