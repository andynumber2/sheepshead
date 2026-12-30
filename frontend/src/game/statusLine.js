import { effectiveSuit, getLedSuit } from '@shared/gameEngine.js'
import { cardLabel, UNDER_CARD_ID } from '../lib/cards.js'
import { words } from '../lib/wording.js'
import { currentTurnPlayer, legalCardIds } from './turns.js'
import { stakesOf, trickPoints } from './tableModel.js'
import { callChoices } from './decisions.js'

const plain = text => ({ text, urgent: false, error: false })
const urgent = text => ({ text, urgent: true, error: false })
const failed = text => ({ text, urgent: false, error: true })

/**
 * The one line that always says what is happening.
 *
 * actorId  - the player this screen may act for right now (the viewer, or in
 *            test mode whoever's turn it is), or null for someone watching
 * hold     - the finished trick being shown: { winnerId, cardId, points }
 * failure  - why the last action did not work
 */
export function statusFor({ state, players, actorId, viewerId, hold = null, underSuit = null, offline = false, failure = null }) {
  if (offline) return failed(words.connectionLost)
  if (failure) return failed(failure)
  const nameOf = uid => players.find(p => String(p.user_id) === uid)?.username ?? uid

  if (hold) {
    const card = cardLabel(hold.cardId)
    if (hold.winnerId === viewerId) return plain(words.youTakeIt(card, hold.points))
    return plain(words.takesIt(nameOf(hold.winnerId), card, hold.points))
  }

  if (state.phase === 'misdeal') return plain(words.misdealHeading(nameOf(String(state.misdeal.userId))))

  const turn = currentTurnPlayer(state)
  if (!turn) return plain('')
  const news = newsLine(state, uid => (uid === viewerId ? words.you : nameOf(uid)))
  if (turn !== actorId) return plain(news + words.theirTurn(nameOf(turn)))

  let task = taskFor(state, turn, underSuit)
  if (turn !== viewerId) return urgent(words.actingForTask(nameOf(turn), task))
  if (state.phase === 'playing') task = news + task
  return urgent(task)
}

// Something the whole table should know before the first card.
function newsLine(state, who) {
  const say = text => `${text}. `
  const total = stakesOf(state).total
  if (state.phase === 'picking' && state.doublerMultiplier > 1) return say(words.everyonePassed(state.doublerMultiplier))
  const beforeFirstCard = state.phase === 'playing' && state.tricks.length === 0 && state.currentTrick.length === 0
  if (!beforeFirstCard) return ''
  if (state.crackState === 'recracked') return say(words.recracked(who(state.recrackerId), total))
  if (state.crackState === 'cracked') return say(words.cracked(who(state.crackerId), total))
  if (state.isLeaster) return say(words.leasterStarts)
  return ''
}

function taskFor(state, uid, underSuit) {
  if (state.phase === 'picking') return words.pickOrPass
  if (state.phase === 'burying') return words.buryTwo
  if (state.phase === 'calling') {
    if (underSuit) return words.placeUnderFor(cardLabel(`A${underSuit}`))
    if (callChoices(state, state.hands[uid]).underSuits.length > 0) return words.callAnAce
    return words.callPartner
  }
  if (state.currentTrick.length === 0) return leadText(state, uid)
  const led = getLedSuit(state.currentTrick, state)
  const suit = words.suits[led]
  const legal = legalCardIds(state, uid)
  const canFollow = legal.includes(UNDER_CARD_ID) || state.hands[uid].some(c => legal.includes(c.id) && effectiveSuit(c) === led)
  if (canFollow) return words.yourTurnFollow(suit)
  return words.yourTurnNone(suit)
}

function leadText(state, uid) {
  const last = state.tricks[state.tricks.length - 1]
  if (last?.winner !== uid) return words.yourLead
  const points = trickPoints(last.plays)
  if (points === null) return words.yourLead
  return words.youTookLead(points)
}
