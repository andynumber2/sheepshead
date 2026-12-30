import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { toCard, UNDER_CARD_ID } from '../lib/cards.js'
import { shownCard, trickPoints } from './tableModel.js'

// How long a finished trick stays on the table. A first guess, to be tuned once
// it has been played live.
export const TRICK_HOLD_MS = 1700
const RETRY_MS = 1000

/**
 * Decides what the table shows and when, so a player can follow the game by
 * looking at it. The server deals the next hand the moment one ends; this holds
 * the finished trick, then opens the hand's result.
 *
 * Returns:
 *  shown   - the game response to draw. It lags behind the live one only while
 *            the last trick of a hand is on the table.
 *  trick   - the plays on the table
 *  hold    - the finished trick being shown: { winnerId, cardId, points }, or null
 *  result  - { digest, missed } while the result panel is open, or null
 *  frozen  - the hand is over and its final trick is still being shown
 *  paused  - nothing may be played, by this player or for a bot
 */
export function useTableFlow(game) {
  const [shown, setShown] = useState(null)
  const [hold, setHold] = useState(null)
  const [frozen, setFrozen] = useState(false)
  const [result, setResult] = useState(null)

  const live = useRef(null)          // the newest game response
  const seen = useRef(null)          // { gameId, lastHand, handNumber, tricks }
  const timer = useRef(null)
  const ending = useRef(false)
  const resultOpen = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])

  const wait = ms => new Promise(resolve => {
    clearTimeout(timer.current)
    timer.current = setTimeout(resolve, ms)
  })

  const release = useCallback(() => {
    ending.current = false
    setFrozen(false)
    setHold(null)
    setShown(live.current)
  }, [])

  useEffect(() => {
    if (!game) return
    live.current = game
    const before = seen.current
    const now = {
      gameId: game.id,
      lastHand: game.last_hand_number ?? 0,
      handNumber: game.state?.handNumber ?? null,
      tricks: game.state?.tricks?.length ?? 0,
    }
    seen.current = now

    // The first look at a game is the starting point: whatever already happened
    // is not news.
    if (!before || before.gameId !== game.id) {
      setShown(game)
      return
    }
    if (now.lastHand > before.lastHand) {
      endHand(before.lastHand, now.lastHand)
      return
    }
    if (ending.current) return
    if (now.handNumber === before.handNumber && now.tricks > before.tricks) {
      showTrick(game.state.lastTrick, game.state.tricks[now.tricks - 1].winner)
      wait(TRICK_HOLD_MS).then(() => { if (mounted.current && !ending.current) setHold(null) })
    }
    setShown(game)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game])

  function showTrick(plays, winnerId, points = trickPoints(plays)) {
    setHold({ plays, winnerId, cardId: shownCard(plays.find(p => p.userId === winnerId)), points })
  }

  // One or more hands ended since the last poll.
  async function endHand(lastSeen, newest) {
    ending.current = true
    setFrozen(true)
    const gameId = live.current.id
    let ended
    try {
      ended = await loadEnded(gameId, lastSeen, newest)
    } catch {
      await wait(RETRY_MS)
      ended = await loadEnded(gameId, lastSeen, newest).catch(() => ({ digest: null, others: 0 }))
    }
    if (!mounted.current || seen.current.lastHand !== newest) return   // a later hand took over
    const { digest, others } = ended
    if (digest && digest.tricks.length > 0 && !resultOpen.current) {
      const final = finalTrick(digest, live.current.state)
      setShown(open => withFinalTrick(open, digest, final))
      showTrick(final.plays, final.winnerId, final.points)
      await wait(TRICK_HOLD_MS)
      if (!mounted.current || seen.current.lastHand !== newest) return
    }
    release()
    if (!digest) return
    setResult(open => ({ digest, missed: others + (open ? open.missed + 1 : 0) }))
    resultOpen.current = true
  }

  const closeResult = useCallback(() => {
    resultOpen.current = false
    setResult(null)
  }, [])

  const drawn = shown ?? game
  return {
    shown: drawn,
    trick: hold?.plays ?? drawn?.state?.currentTrick ?? [],
    hold, frozen, result, closeResult,
    paused: !!hold || frozen || !!result,
  }
}

// The newest ended hand that has a result, and how many others had one.
// Doublers and misdeals have none.
async function loadEnded(gameId, lastSeen, newest) {
  if (newest - lastSeen === 1) {
    const digest = await api.recap.getDigest(gameId, newest)
    return { digest: digest.result ? digest : null, others: 0 }
  }
  const { hands } = await api.recap.listHands(gameId)
  const withResult = hands.filter(h => h.handNumber > lastSeen && h.handNumber <= newest && h.result)
  if (withResult.length === 0) return { digest: null, others: 0 }
  return { digest: await api.recap.getDigest(gameId, withResult[0].handNumber), others: withResult.length - 1 }
}

// The table as it stood when the last card fell: six tricks and no cards left.
// The polls never show this moment, because the next hand is dealt with it.
function withFinalTrick(game, digest, final) {
  if (!game?.state) return game
  const { state } = game
  const tricks = digest.tricks.map((t, i) => state.tricks[i] ?? { winner: t.winnerUserId, plays: t.plays.slice(0, 5).map(p => ({ userId: p.userId, card: toCard(p.card) })) })
  tricks[tricks.length - 1] = { winner: final.winnerId, plays: final.plays }
  const hands = Object.fromEntries(Object.keys(state.hands).map(id => [id, []]))
  const underCard = state.underCard && { ...state.underCard, played: true }
  return { ...game, state: { ...state, tricks, hands, underCard, currentTrick: [] } }
}

// The last trick of a finished hand. The next hand's state still carries it,
// with the under card hidden as it was in play; a paused game has no state, so
// the recap fills in. A leaster's blind joins the last trick for scoring only,
// so it is not part of the five cards.
function finalTrick(digest, state) {
  const trick = digest.tricks[digest.tricks.length - 1]
  const fromRecap = trick.plays.slice(0, 5).map(p => ({ userId: p.userId, card: toCard(p.card) }))
  const live = state?.lastTrick ?? []
  const isSame = live.length === 5 && live.every((p, i) => p.userId === fromRecap[i].userId && (p.card.id === fromRecap[i].card.id || p.card.id === UNDER_CARD_ID))
  let plays = fromRecap
  if (isSame) plays = live
  return { plays, winnerId: trick.winnerUserId, points: trick.cardPoints }
}
