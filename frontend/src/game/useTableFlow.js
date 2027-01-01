import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { toCard, UNDER_CARD_ID } from '../lib/cards.js'
import { shownCard, trickPoints } from './tableModel.js'

// How long a finished trick stays on the table. A first guess, to be tuned once
// it has been played live.
export const TRICK_HOLD_MS = 1700
const LOAD_MS = 5000     // the longest the table waits for a result
const MAX_TRIES = 10     // then the result is given up; hand history still has it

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
 *  notice  - nobody picked, and the player has not read it yet:
 *            { kind: 'doubler', times } or { kind: 'leaster' }, or null
 *  oldHand - the hand everyone passed is still on the table, behind the notice
 *  paused  - nothing may be played, by this player or for a bot
 *  caughtUp - the newest hand is on the table and there is nothing to read first.
 *            Not the opposite of paused: right after a hand ends, and while its
 *            result cannot be loaded, the table is free but a result still follows.
 */
export function useTableFlow(game) {
  const [shown, setShown] = useState(null)
  const [hold, setHold] = useState(null)
  const [frozen, setFrozen] = useState(false)
  const [result, setResult] = useState(null)
  const [notice, setNotice] = useState(null)
  const [oldHand, setOldHand] = useState(false)

  const live = useRef(null)          // the newest game response
  const drawnHand = useRef(null)     // the hand number on the table
  const tricks = useRef(0)           // how many of its tricks have been shown
  const settled = useRef(0)          // the last hand whose end has been dealt with
  const failures = useRef(0)         // tries that failed for the hand after it
  const settling = useRef(false)
  const timer = useRef(null)
  const resultOpen = useRef(false)
  const keepsOldHand = useRef(false)
  const leasterSeen = useRef(null)   // the hand number of the last Leaster drawn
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

  function draw(next) {
    drawnHand.current = next.state?.handNumber ?? null
    tricks.current = next.state?.tricks?.length ?? 0
    setShown(next)
    if (!next.state?.isLeaster || leasterSeen.current === next.state.handNumber) return
    leasterSeen.current = next.state.handNumber
    setNotice({ kind: 'leaster' })
  }

  function keepOldHand(keep) {
    keepsOldHand.current = keep
    setOldHand(keep)
  }

  function dropNotice() {
    setNotice(null)
    keepOldHand(false)
  }

  useEffect(() => {
    if (!game) return
    const lastHand = game.last_hand_number ?? 0

    // The first look at a game is the starting point: whatever already happened
    // is not news.
    if (live.current?.id !== game.id) {
      live.current = game
      settled.current = lastHand
      if (game.state?.isLeaster) leasterSeen.current = game.state.handNumber
      dropNotice()
      draw(game)
      return
    }
    // A slow answer can arrive after a newer one. Hands never un-finish.
    if (lastHand < (live.current.last_hand_number ?? 0)) return

    live.current = game
    if (settling.current) return
    if (lastHand > settled.current) {
      settleHands()
      return
    }
    if (!game.state) dropNotice()   // paused or ended: there is no next hand to wait for
    if (keepsOldHand.current) return
    const { state } = game
    const count = state?.tricks?.length ?? 0
    if (state && state.handNumber === drawnHand.current && count > tricks.current) {
      showTrick(state.lastTrick, state.tricks[count - 1].winner)
      wait(TRICK_HOLD_MS).then(() => { if (mounted.current && !settling.current) setHold(null) })
    }
    draw(game)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game])

  function showTrick(plays, winnerId, points = trickPoints(plays)) {
    setHold({ plays, winnerId, cardId: shownCard(plays.find(p => p.userId === winnerId)), points })
  }

  // Deals with every hand that has ended since the last one it dealt with, and
  // with any that end meanwhile. Hands are never skipped: a recap that cannot
  // be loaded lets the table move on and is asked for again on a later poll.
  async function settleHands() {
    settling.current = true
    const gameId = live.current.id
    const isCurrent = () => mounted.current && live.current.id === gameId
    while (isCurrent() && (live.current.last_hand_number ?? 0) > settled.current) {
      const from = settled.current
      const to = live.current.last_hand_number
      const onTable = drawnHand.current !== null && drawnHand.current <= to
      setFrozen(onTable)

      let ended = null
      try {
        ended = await loadEnded(gameId, from, to)
        failures.current = 0
      } catch {
        failures.current += 1
        if (failures.current < MAX_TRIES) break
        failures.current = 0
      }
      if (!isCurrent()) return
      settled.current = to
      const digest = ended?.digest
      const times = live.current.state?.doublerMultiplier ?? 1
      const isDoubler = !!ended?.doubler && times > 1
      if (!digest) {
        if (!isDoubler) continue
        if (onTable && !resultOpen.current) keepOldHand(true)
        setNotice({ kind: 'doubler', times })
        continue
      }

      // The final trick belongs on the table only if that hand is still there.
      if (onTable && digest.handNumber === drawnHand.current && digest.tricks.length > 0 && !resultOpen.current) {
        const final = finalTrick(digest, live.current.state)
        setShown(open => withFinalTrick(open, digest, final))
        showTrick(final.plays, final.winnerId, final.points)
        await wait(TRICK_HOLD_MS)
        if (!isCurrent()) return
      }
      resultOpen.current = true
      setResult(open => ({ digest, missed: ended.others + (open ? open.missed + 1 : 0) }))
      setHold(null)
      dropNotice()
      if (isDoubler) setNotice({ kind: 'doubler', times })
      draw(live.current)
    }
    settling.current = false
    if (!isCurrent()) return
    setFrozen(false)
    setHold(null)
    if (!live.current.state) dropNotice()
    if (!keepsOldHand.current) draw(live.current)
  }

  const closeResult = useCallback(() => {
    resultOpen.current = false
    setResult(null)
  }, [])

  const closeNotice = () => {
    const wasOldHand = keepsOldHand.current
    dropNotice()
    if (wasOldHand) draw(live.current)
  }

  const drawn = shown ?? game
  const paused = !!hold || frozen || !!result || !!notice
  const isNewest = !!game?.state && drawn.state?.handNumber === game.state.handNumber
  const isSettled = settled.current >= (game?.last_hand_number ?? 0)
  return {
    shown: drawn,
    trick: hold?.plays ?? drawn?.state?.currentTrick ?? [],
    hold, frozen, result, closeResult, notice, closeNotice, oldHand,
    paused, caughtUp: !paused && isNewest && isSettled,
  }
}

function withTimeout(promise, ms) {
  let timer
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out.')), ms) })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

// The newest ended hand that has a result, how many others had one, and whether
// the newest hand of all was a Doubler. Doublers and misdeals have no result.
async function loadEnded(gameId, lastSeen, newest) {
  if (newest - lastSeen === 1) {
    const digest = await withTimeout(api.recap.getDigest(gameId, newest), LOAD_MS)
    return { digest: digest.result ? digest : null, others: 0, doubler: digest.variant === 'no_pick' }
  }
  const { hands } = await withTimeout(api.recap.listHands(gameId), LOAD_MS)
  const withResult = hands.filter(h => h.handNumber > lastSeen && h.handNumber <= newest && h.result)
  const doubler = hands.some(h => h.handNumber === newest && h.variant === 'no_pick')
  if (withResult.length === 0) return { digest: null, others: 0, doubler }
  const digest = await withTimeout(api.recap.getDigest(gameId, withResult[0].handNumber), LOAD_MS)
  return { digest, others: withResult.length - 1, doubler }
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
