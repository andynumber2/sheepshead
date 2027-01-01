import { cardLabel } from '../lib/cards.js'
import { words } from '../lib/wording.js'
import { currentTurnPlayer } from './turns.js'
import { calledCardId, trickPoints } from './tableModel.js'
import { callChoices, crackChoice } from './decisions.js'

// Longer names are cut in the lines with the most to say, so they fit a phone.
const LONGEST_NAME = 12

const plain = text => ({ text, urgent: false, error: false })
const urgent = text => ({ text, urgent: true, error: false })
const failed = text => ({ text, urgent: false, error: true })

/**
 * The one line that always says what is happening.
 *
 * actorId  - the player this screen may act for right now (the viewer, or in
 *            test mode whoever's turn it is), or null for someone watching
 * hold     - the finished trick being shown: { winnerId, cardId, points }
 * over     - the hand on the table has ended, so nobody has the turn
 * leadSeconds - how long a bot still waits before it leads the first card
 * crackTimeIsUp - that wait is over, so nobody is asked to crack any more
 * failure  - why the last action did not work
 *
 * `spoken` is set when a screen reader should hear something else: a countdown
 * would be read out every second.
 */
export function statusFor({ state, players, actorId, viewerId, hold = null, over = false, underSuit = null, leadSeconds = 0, crackTimeIsUp = false, offline = false, failure = null }) {
  if (offline) return failed(words.connectionLost)
  if (failure) return failed(failure)
  const nameOf = uid => players.find(p => String(p.user_id) === uid)?.username ?? uid

  if (hold) {
    const card = cardLabel(hold.cardId)
    if (hold.winnerId === viewerId) return plain(words.youTakeIt(card, hold.points))
    return plain(words.takesIt(nameOf(hold.winnerId), card, hold.points))
  }

  if (over) return plain('')
  if (state.phase === 'misdeal') return plain(words.misdealHeading(nameOf(String(state.misdeal.userId))))

  const turn = currentTurnPlayer(state)
  if (!turn) return plain('')
  const who = uid => (uid === viewerId ? words.you : nameOf(uid))
  const news = newsLine(state, uid => shortName(who(uid)))
  const mayCrack = actorId && !crackTimeIsUp && crackChoice(state, actorId) === 'crack'
  if (turn !== actorId && mayCrack) return urgent(crackQuestion(state, nameOf(state.picker)))
  if (turn !== actorId) {
    let name = nameOf(turn)
    if (news) name = shortName(name)
    if (leadSeconds === 0 || !isBeforeFirstCard(state)) return plain(news + words.theirTurn(name))
    return { ...plain(news + words.leadsIn(name, leadSeconds)), spoken: newsLine(state, who) + words.theirTurn(nameOf(turn)) }
  }

  let task = taskFor(state, turn, underSuit)
  if (turn !== viewerId) {
    if (task === words.yourTurn) return urgent(words.actingFor(nameOf(turn)))
    return urgent(words.actingForTask(nameOf(turn), task))
  }
  if (state.phase === 'playing') task = news + task
  return urgent(task)
}

// What the picker did, for a player who may still have been reading the last
// result while it happened.
function crackQuestion(state, picker) {
  const declared = (state.blitzes ?? []).find(b => b.userId === state.picker)
  const cardId = calledCardId(state)
  return words.mayCrack(shortName(picker), declared ? words.blitzMark[declared.type] : null, cardId && cardLabel(cardId))
}

function shortName(name) {
  if (name.length <= LONGEST_NAME) return name
  return `${name.slice(0, LONGEST_NAME - 1)}…`
}

const isBeforeFirstCard = state => state.phase === 'playing' && state.tricks.length === 0 && state.currentTrick.length === 0

// Something the whole table should know before the first card. A Doubler and a
// Leaster have a panel of their own.
function newsLine(state, who) {
  const say = text => `${text}. `
  if (!isBeforeFirstCard(state)) return ''
  if (state.crackState === 'recracked') return say(words.recracked(who(state.recrackerId)))
  if (state.crackState === 'cracked') return say(words.cracked(who(state.crackerId)))
  return ''
}

function taskFor(state, uid, underSuit) {
  if (state.phase === 'picking') return words.pickTheBlind
  if (state.phase === 'burying') return words.buryTwo
  if (state.phase === 'calling') {
    if (underSuit) return words.placeUnderFor(cardLabel(`A${underSuit}`))
    if (callChoices(state, state.hands[uid]).underSuits.length > 0) return words.callAnAce
    return words.callPartner
  }
  if (state.currentTrick.length === 0) return leadText(state, uid)
  return words.yourTurn
}

function leadText(state, uid) {
  const last = state.tricks[state.tricks.length - 1]
  if (last?.winner !== uid) return words.yourLead
  const points = trickPoints(last.plays)
  if (points === null) return words.yourLead
  return words.youTookLead(points)
}
