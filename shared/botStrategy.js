// ─── Play Bot Strategy ────────────────────────────────────────────────────────
// Pluggable strategy module for play bots.
// All decision functions receive a redacted player view (getPlayerView output)
// so the bot has no knowledge of opponents' hands — no cheating.

import {
  isTrump, cardPoints, effectiveSuit, trumpRank, suitRank, schwanzerCardPoints,
  getCalledCardId, beats, getLegalCards,
} from './gameEngine.js'
import { currentWinner, handScore, handScoreWith, bestVoidBury, computeMustHold, teammateWinning, isGuaranteedWinner, cheapestGuaranteedWin, pickBySchmearPriority, resolveView, opponentsRemaining } from './botInference.js'

// ─── Card comparison helpers ──────────────────────────────────────────────────

function lowestCard(cards) {
  // Prefer non-trump, then by point value ascending, then by trump rank descending (weaker trump)
  return cards.reduce((best, c) => {
    const bestPts = cardPoints(best)
    const cPts = cardPoints(c)
    const bestTrump = isTrump(best)
    const cTrump = isTrump(c)
    if (!cTrump && bestTrump) return c
    if (cTrump && !bestTrump) return best
    if (cPts !== bestPts) return cPts < bestPts ? c : best
    if (cTrump && bestTrump) return trumpRank(c) > trumpRank(best) ? c : best
    return best
  })
}

function highestTrump(cards) {
  const trumps = cards.filter(c => isTrump(c))
  if (trumps.length === 0) return null
  return trumps.reduce((best, c) => trumpRank(c) < trumpRank(best) ? c : best)
}

function weakestTrump(cards) {
  const trumps = cards.filter(c => isTrump(c))
  if (trumps.length === 0) return null
  return trumps.reduce((best, c) => trumpRank(c) > trumpRank(best) ? c : best)
}

function highestValueCard(cards) {
  return cards.reduce((best, c) => cardPoints(c) > cardPoints(best) ? c : best)
}

function cheapestWinningTrump(cards) {
  const POINT_DIAMONDS = new Set(['AD', '10D', 'KD'])
  const PIP_DIAMONDS = new Set(['9D', '8D', '7D'])
  const pointD = cards.filter(c => POINT_DIAMONDS.has(c.id))
  const pipD = cards.filter(c => PIP_DIAMONDS.has(c.id))
  const highTrump = cards.filter(c => c.rank === 'Q' || c.rank === 'J')
  const group = pointD.length > 0 ? pointD : pipD.length > 0 ? pipD : highTrump
  return group.reduce((best, c) => trumpRank(c) > trumpRank(best) ? c : best)
}

// ─── decidePick ───────────────────────────────────────────────────────────────
// Calibrated values from scripts/simulate-pick.mjs targeting ~15% no-pick rate (issue #126).
export const PICK_THRESHOLD_BASE = 35
export const PICK_THRESHOLD_DISCOUNT = 2

export function pickThreshold(passesSoFar) {
  return PICK_THRESHOLD_BASE - PICK_THRESHOLD_DISCOUNT * passesSoFar
}

// Parameterized core — used by the simulator to sweep base/discount values.
export function decidePickWith(view, userId, base, discount) {
  return decidePickWithAll(view, userId, base, discount, undefined)
}

export function decidePickWithAll(view, userId, base, discount, scoreWeights) {
  const hand = view.hands[userId]
  const visible = hand.filter(c => !c.hidden)

  // Hard veto: too few trump → never pick.
  const trumpCount = visible.filter(c => isTrump(c)).length
  if (trumpCount <= 2) return false

  const passesSoFar = view.pickIndex ?? 0
  return handScoreWith(hand, scoreWeights) >= base - discount * passesSoFar
}

export function decidePick(view, userId) {
  return decidePickWith(view, userId, PICK_THRESHOLD_BASE, PICK_THRESHOLD_DISCOUNT)
}

// ─── preferredBlitz ───────────────────────────────────────────────────────────
// The blitz a bot declares when it can choose. A Queen blitz is preferred over a Johnny
// Blitz because it tells the partner exactly which two trump the bot holds.
// Returns the player's black or red entry, else their johnny entry, else null.
export function preferredBlitz(view, userId) {
  const mine = (view.potentialBlitzes ?? []).filter(b => b.userId === userId)
  const queen = mine.find(b => b.type === 'black' || b.type === 'red')
  if (queen) return queen
  return mine.find(b => b.type === 'johnny') ?? null
}

// ─── decideBlitz ──────────────────────────────────────────────────────────────
// Called only when the bot has a potentialBlitz available. Returns true if the
// bot should declare the blitz (picking + 2x multiplier) rather than plain pick.
export function decideBlitz(view, userId) {
  const hand = view.hands[userId]
  const schwanzerPts = hand.reduce((sum, c) => sum + schwanzerCardPoints(c), 0)
  // Blitz only with the strongest hands (7+ schwanzer points)
  return schwanzerPts >= 7
}

// ─── decideBury ───────────────────────────────────────────────────────────────
export function decideBury(view, userId) {
  const hand = view.hands[userId]  // 8 cards after picking up blind

  const voidCards = bestVoidBury(hand)
  if (voidCards) return voidCards

  const mustHold = computeMustHold(hand)

  // Bury: non-trump first, then sorted by point value descending
  const candidates = hand
    .filter(c => !mustHold.includes(c.id))
    .sort((a, b) => {
      const aTrump = isTrump(a) ? 1 : 0
      const bTrump = isTrump(b) ? 1 : 0
      if (aTrump !== bTrump) return aTrump - bTrump
      return cardPoints(b) - cardPoints(a)
    })

  return candidates.slice(0, 2).map(c => c.id)
}

// ─── decideCall ───────────────────────────────────────────────────────────────
export function decideCall(view, userId) {
  const { callMode, hands, buried: buriedCards } = view
  const hand = hands[userId]

  // Go alone with a dominant trump hand
  const trumpCount = hand.filter(c => isTrump(c)).length
  const queenCount = hand.filter(c => c.rank === 'Q').length
  if (trumpCount >= 6 && queenCount >= 2) return { type: 'alone' }

  const buried = (buriedCards ?? []).filter(c => !c.hidden)
  const suits = ['C', 'H', 'S']

  if (callMode === 'ace') {
    // Try normal ace call: suits where picker doesn't hold/bury the ace and holds fail cards
    const normalSuits = suits.filter(suit => {
      const aceId = `A${suit}`
      return !hand.some(c => c.id === aceId)
        && !buried.some(c => c.id === aceId)
        && hand.some(c => c.suit === suit && !isTrump(c))
    })

    if (normalSuits.length > 0) {
      // Fewest fail cards of that suit → most likely an opponent holds the ace
      const ranked = normalSuits
        .map(suit => ({ suit, count: hand.filter(c => c.suit === suit && !isTrump(c)).length }))
        .sort((a, b) => a.count - b.count)
      return { type: 'ace', suit: ranked[0].suit }
    }

    // Try ace-under call: suits where picker doesn't hold/bury the ace and has NO fail cards
    const underSuits = suits.filter(suit => {
      const aceId = `A${suit}`
      return !hand.some(c => c.id === aceId)
        && !buried.some(c => c.id === aceId)
        && !hand.some(c => c.suit === suit && !isTrump(c))
    })

    if (underSuits.length > 0) {
      const suit = underSuits[0]
      const fails = hand.filter(c => !isTrump(c))
      const underCard = fails.length > 0 ? lowestCard(fails) : weakestTrump(hand)
      return { type: 'ace_under', suit, underCardId: underCard.id }
    }

    return { type: 'alone' }
  }

  if (callMode === 'ten') {
    const validSuits = suits.filter(suit => {
      const tenId = `10${suit}`
      return !hand.some(c => c.id === tenId) && !buried.some(c => c.id === tenId)
    })
    if (validSuits.length === 0) return { type: 'alone' }
    const ranked = validSuits
      .map(suit => ({ suit, count: hand.filter(c => c.suit === suit && !isTrump(c)).length }))
      .sort((a, b) => a.count - b.count)
    return { type: 'ten', suit: ranked[0].suit }
  }

  if (callMode === 'king') {
    const validSuits = suits.filter(suit => {
      const kingId = `K${suit}`
      return !hand.some(c => c.id === kingId) && !buried.some(c => c.id === kingId)
    })
    if (validSuits.length === 0) return { type: 'alone' }
    const ranked = validSuits
      .map(suit => ({ suit, count: hand.filter(c => c.suit === suit && !isTrump(c)).length }))
      .sort((a, b) => a.count - b.count)
    return { type: 'king', suit: ranked[0].suit }
  }

  return { type: 'alone' }
}

// ─── decidePlay ───────────────────────────────────────────────────────────────
export function decidePlay(view, userId) {
  const legal = getLegalCards(view, userId)
  if (legal.length === 0) throw new Error(`Bot ${userId} has no legal cards to play`)

  const realCards = legal.filter(c => !c.isUnderCard)

  // Under card is the only option
  if (realCards.length === 0) return 'UNDER_CARD'

  const { currentTrick, picker, partner, isLeaster } = view

  // Leaster: minimise trick-taking; play lowest value card
  if (isLeaster) return lowestCard(realCards).id

  const rv = resolveView(view, userId)

  const isLeading = !currentTrick || currentTrick.length === 0
  // `view.partner` is set on picker-team views (the picker sees the partner;
  // the partner sees themselves), so this self-team check is correct as-is.
  // Opponent-side identity checks elsewhere in this file consult deducedPartner
  // to handle the case where view.partner is redacted to null.
  const isPickerTeam = userId === picker || userId === partner

  if (isLeading) {
    if (isPickerTeam) {
      // Cash guaranteed winners first, highest value (by points) first.
      // Partner may cash guaranteed trump winners; picker only cashes guaranteed fails.
      const guaranteedWinners = realCards
        .filter(c => isGuaranteedWinner(c, rv, userId))
        .sort((a, b) => cardPoints(b) - cardPoints(a))
      if (guaranteedWinners.length > 0) return guaranteedWinners[0].id
      // Lead strongest trump. Partner always leads trump back if able.
      const best = highestTrump(realCards)
      if (best) return best.id

      // Partner with no trump: lead lowest non-called-suit fail to avoid tipping
      // the called suit. Only fall back to called suit if it's the only option.
      if (userId === partner) {
        const { calledSuit } = view
        const nonCalledFails = realCards.filter(c => effectiveSuit(c) !== calledSuit)
        if (nonCalledFails.length > 0) return lowestCard(nonCalledFails).id
        return lowestCard(realCards).id
      }

      // No trump; lead highest-value fail card — but avoid suits where an opponent
      // is known void (Wire 1: they could trump in). Prefer a safe suit if available.
      // Wire 1 applies to the picker (not the partner, who follows a different lead-back strategy).
      {
        const allIds = Object.keys(view.hands)
        const opponentIds = allIds.filter(id => id !== picker && id !== partner)
        const nonTrumpVoids = rv.resolvedNonTrumpVoids
        const failCards = realCards.filter(c => !isTrump(c))
        const safeFails = failCards.filter(card => {
          const suit = effectiveSuit(card)
          return !opponentIds.some(id => nonTrumpVoids.get(id)?.has(suit))
        })
        if (safeFails.length > 0) return highestValueCard(safeFails).id
        return highestValueCard(realCards).id
      }
    } else {
      // Cash any guaranteed non-trump winner (excluding the called card which can't be led before reveal)
      {
        const calledCardId = rv.calledCardId
        const guaranteedFails = realCards
          .filter(c => !isTrump(c) && c.id !== calledCardId && isGuaranteedWinner(c, rv, userId))
          .sort((a, b) => cardPoints(b) - cardPoints(a))
        if (guaranteedFails.length > 0) return guaranteedFails[0].id
      }
      // Lead called suit to flush out the partner whose identity is not yet deduced —
      // skipped if partner identity is already known from public information (crack/recrack/elimination).
      const { calledSuit } = view
      const nonTrump = realCards.filter(c => !isTrump(c))
      if (rv.resolvedPartner === null && calledSuit) {
        const calledSuitCards = nonTrump.filter(c => effectiveSuit(c) === calledSuit)
        if (calledSuitCards.length > 0) return lowestCard(calledSuitCards).id
      }
      // Wire 2: when the partner identity is known, lead into a picker-team member's
      // known fail-suit void to force them to trump or waste a card.
      // Only fires when deducedPartner !== null (otherwise the called-suit flush above handles it).
      {
        const calledCardId = rv.calledCardId
        const knownPartner = rv.resolvedPartner
        if (knownPartner !== null) {
          const nonTrumpVoids = rv.resolvedNonTrumpVoids
          const pickerTeamIds = [picker, knownPartner].filter(Boolean)
          // Candidate fail cards: non-trump, not the called card
          const failLeads = nonTrump.filter(c => c.id !== calledCardId)
          // Find cards in suits where at least one picker-team member is void
          const voidSuitCards = failLeads.filter(card => {
            const suit = effectiveSuit(card)
            return pickerTeamIds.some(id => nonTrumpVoids.get(id)?.has(suit))
          })
          if (voidSuitCards.length > 0) return lowestCard(voidSuitCards).id
        }
      }
      // Otherwise: lead lowest non-trump to avoid burning trump
      if (nonTrump.length > 0) return lowestCard(nonTrump).id
      return lowestCard(realCards).id
    }
  }

  // Following a trick
  const first = currentTrick[0]
  const ledSuit = first.declaredSuit ?? effectiveSuit(first.card)

  if (isPickerTeam) {
    // Schmear: dump highest-point card on teammate's winning trick,
    // unless an opponent still to play could trump over the teammate.
    // When safe=true (trick confirmed safe), fall back to trump A/10/K if no high-point fail.
    // Never schmear J or Q regardless of safety.
    if (teammateWinning(rv, userId)) {
      const schmear = (safe = false) => {
        const nonTrump = realCards.filter(c => !isTrump(c))
        const highPointFail = nonTrump.filter(c => c.rank === 'A' || c.rank === '10' || c.rank === 'K')
        if (highPointFail.length > 0) {
          // Pass the bot's full hand (not realCards) so the suit-count tiebreak counts
          // suits across the entire remaining hand, not just legal plays.
          const pick = pickBySchmearPriority(highPointFail, 'fail', view.hands[userId])
          if (pick) return pick.id
        }
        if (safe) {
          const trumpFallback = realCards.filter(c => isTrump(c) && (c.rank === 'A' || c.rank === '10' || c.rank === 'K'))
          if (trumpFallback.length > 0) {
            const pick = pickBySchmearPriority(trumpFallback, 'trump', view.hands[userId])
            if (pick) return pick.id
          }
        }
        return lowestCard(realCards).id
      }

      const winnerPlay = currentWinner(currentTrick)
      const oppsRemaining = opponentsRemaining(currentTrick, view, userId, picker, partner)

      const teammateSafe = oppsRemaining === 0 ||
        isGuaranteedWinner(winnerPlay.card, rv, userId)

      if (teammateSafe) return schmear(true)

      // Not safe — opponent could overtake.
      // A low trump lead asks the partner to contest the trick. After any other
      // card of the picker's, the partner trusts the picker's trump and schmears.
      const pickerLedLowTrump = winnerPlay === first && ledSuit === 'T' &&
        first.card.rank !== 'Q' && first.card.rank !== 'J'
      if (userId === partner && !pickerLedLowTrump) return schmear()

      // Try to secure the trick.
      const winningLocal = realCards.filter(card => {
        for (const play of currentTrick) {
          if (!beats(card, play.card, ledSuit)) return false
        }
        return true
      })
      const takeover = cheapestGuaranteedWin(winningLocal, rv, userId)
      if (takeover) return takeover.id
      const highTrump = highestTrump(winningLocal)
      if (highTrump) return highTrump.id  // risk reduction
      return schmear()  // fallback
    }

    // Try to win with the most efficient card
    const winning = realCards.filter(c => {
      for (const play of currentTrick) {
        if (!beats(c, play.card, ledSuit)) return false
      }
      return true
    })
    if (winning.length > 0) {
      const nonTrumpWins = winning.filter(c => !isTrump(c))
      if (nonTrumpWins.length > 0) {
        const oppsRemaining = opponentsRemaining(currentTrick, view, userId, picker, partner)
        const bestNonTrumpWin = highestValueCard(nonTrumpWins)
        // Checking only the best non-trump winner is sufficient: in a fail-led trick
        // all nonTrumpWins are the same suit, so if the highest-value card isn't
        // guaranteed (a higher same-suit rank is unaccounted for), none of them are.
        const safeFromTrumpIn = oppsRemaining === 0 ||
          isGuaranteedWinner(bestNonTrumpWin, rv, userId)
        if (safeFromTrumpIn) {
          return bestNonTrumpWin.id
        }
        return lowestCard(nonTrumpWins).id
      }

      // Trump wins only — compute how many opposing players have yet to play
      const oppsRemaining = opponentsRemaining(currentTrick, view, userId, picker, partner)

      if (ledSuit === 'T') {
        // Scenario 1: Trump trick
        if (oppsRemaining === 0) return cheapestWinningTrump(winning).id
        const guaranteed = cheapestGuaranteedWin(winning, rv, userId)
        if (guaranteed) return guaranteed.id
        return highestTrump(winning).id
      }

      // Scenario 2: Fail trick, bot is void, playing trump to contest the lead
      if (userId === picker) {
        const safeWinning = oppsRemaining === 0
          ? winning
          : winning.filter(c => isGuaranteedWinner(c, rv, userId))
        if (safeWinning.length > 0) {
          // Trick is secured — maximize card points with schmear priority
          const pick = pickBySchmearPriority(safeWinning, 'trump', view.hands[userId])
          if (pick) return pick.id
          return highestTrump(safeWinning).id
        }
        return highestTrump(winning).id
      }

      // Partner (void in led fail suit).
      const myTrumpCount = realCards.filter(c => isTrump(c)).length
      const playedIds = new Set(currentTrick.map(p => p.userId))
      const pickerStillToPlay = picker !== userId && !playedIds.has(picker)

      if (pickerStillToPlay) {
        // Picker hasn't played; picker likely has trump (picker-strength prior).
        if (myTrumpCount >= 2) {
          // Lead-back insurance: contest aggressively.
          return highestTrump(winning).id
        }
        // Exactly 1 trump: only spend it if guaranteed to win the trick.
        const myOnlyTrump = realCards.find(c => isTrump(c))
        if (myOnlyTrump && isGuaranteedWinner(myOnlyTrump, rv, userId)) {
          return myOnlyTrump.id
        }
        return lowestCard(realCards).id
      }

      // Picker has played but is not winning (schmear intercepts picker-winning case).
      if (myTrumpCount > 1) {
        const guaranteed = cheapestGuaranteedWin(winning, rv, userId)
        if (guaranteed) return guaranteed.id
        return highestTrump(winning).id
      }
      return highestTrump(winning).id  // 1 trump, picker already played — play it
    }

    // Can't win — on a trump-led trick, shed the weakest trump (highest rank index)
    // rather than the cheapest by points, to preserve tactically stronger trump.
    if (ledSuit === 'T') {
      const weak = weakestTrump(realCards)
      if (weak) return weak.id
    }
    return lowestCard(realCards).id
  } else {
    const noTrumpPlayedYet = !currentTrick.some(p => isTrump(p.card))
    // Opponent: schmear on confirmed teammate wins — unless picker-team still to play
    // could trump over the teammate, in which case attempt a guaranteed takeover.
    if (teammateWinning(rv, userId)) {
      const schmearOpp = (safe = false) => {
        const nonTrump = realCards.filter(c => !isTrump(c))
        const highPointFail = nonTrump.filter(c => c.rank === 'A' || c.rank === '10' || c.rank === 'K')
        if (highPointFail.length > 0) {
          const pick = pickBySchmearPriority(highPointFail, 'fail', view.hands[userId])
          if (pick) return pick.id
        }
        if (safe) {
          const trumpFallback = realCards.filter(c => isTrump(c) && (c.rank === 'A' || c.rank === '10' || c.rank === 'K'))
          if (trumpFallback.length > 0) {
            const pick = pickBySchmearPriority(trumpFallback, 'trump', view.hands[userId])
            if (pick) return pick.id
          }
        }
        return lowestCard(realCards).id
      }

      const winnerPlay = currentWinner(currentTrick)
      const playedIdsOpp = new Set(currentTrick.map(p => p.userId))
      const allIdsOpp = Object.keys(view.hands)
      // From opponent POV, "threats" (could overtake teammate) = picker + partner still to play.
      const deducedOpp = rv.resolvedPartner
      const threatsRemaining = allIdsOpp.filter(id =>
        !playedIdsOpp.has(id) && id !== userId && (id === picker || id === deducedOpp)
      ).length

      const teammateSafe = threatsRemaining === 0 ||
        isGuaranteedWinner(winnerPlay.card, rv, userId)

      if (teammateSafe) return schmearOpp(true)

      // #205: calledSuitLedUnrevealed must be checked BEFORE cheapestGuaranteedWin.
      // QC is always a guaranteed winner (rank 0), so cheapestGuaranteedWin would return
      // QC immediately if checked first — bypassing the fall-through to Branch 3's schmear
      // priority, which picks a cheaper trump (e.g. 10D) and preserves QC for later.
      const calledSuitLedUnrevealed = !view.partnerRevealed && !!view.calledSuit && ledSuit === view.calledSuit
      if (calledSuitLedUnrevealed && noTrumpPlayedYet) {
        // fall through to predicted-win / lead-back branches below
      } else {
        const winningOpp = realCards.filter(card => {
          for (const play of currentTrick) {
            if (!beats(card, play.card, ledSuit)) return false
          }
          return true
        })
        const takeover = cheapestGuaranteedWin(winningOpp, rv, userId)
        if (takeover) return takeover.id

        // #165 case 2: void in led fail + winning trump available → trump in with cheapest winner.
        // Forces picker to spend more trump or steals the trick outright.
        const voidInFail = !isTrump(currentTrick[0].card) && realCards.some(c => isTrump(c))
        if (voidInFail) {
          const winningTrump = realCards.filter(c =>
            isTrump(c) && currentTrick.every(play => beats(c, play.card, ledSuit))
          )
          if (winningTrump.length > 0) return lowestCard(winningTrump).id
        }
        // #165 case 3: universal safe fallback — play lowest non-trump regardless of suit.
        // Do not schmear high-point fail onto a trick the picker team may win.
        const nonTrump = realCards.filter(c => !isTrump(c))
        return nonTrump.length > 0 ? lowestCard(nonTrump).id : lowestCard(realCards).id
      }
    }
    // Force-take to enable called-suit lead-back: when the called suit has not been led
    // on this trick AND the partner identity is not yet deduced, and the bot has a
    // called-suit fail card to lead back, win this trick aggressively so the bot can
    // lead the called suit on the next trick and flush the picker's partner.
    {
      const { calledSuit } = view
      const ledThisTrickIsCalled = ledSuit === calledSuit
      // Note: realCards already filters by must-follow rules. If the bot has a called-suit
      // card but is here following a different suit, the called-suit card is in `view.hands[userId]`
      // but not in `realCards`. We need to check the bot's full hand for the lead-back card.
      const fullHand = view.hands[userId] ?? []
      const hasCalledSuitFailInHand = !!calledSuit && fullHand.some(card =>
        !card.hidden && !isTrump(card) && effectiveSuit(card) === calledSuit
      )

      // Skipped if partner has already been deduced from public information —
      // the lead-back goal (flush the unknown partner) is then moot.
      if (rv.resolvedPartner === null && !ledThisTrickIsCalled && hasCalledSuitFailInHand) {
        const winningSet = realCards.filter(card => {
          for (const play of currentTrick) {
            if (!beats(card, play.card, ledSuit)) return false
          }
          return true
        })

        if (winningSet.length > 0) {
          const playedIds = new Set(currentTrick.map(p => p.userId))
          const allIds = Object.keys(view.hands)
          const potentialOppsRemaining = allIds.filter(id =>
            !playedIds.has(id) && id !== userId
          ).length

          const canPlayTrump = winningSet.some(card => isTrump(card))

          if (canPlayTrump) {
            // Void in led suit, or trump led
            if (potentialOppsRemaining > 0) {
              // Highest trump in winning set
              return highestTrump(winningSet).id
            }
            // 0 opps remain — schmear-self with trump priority
            const pick = pickBySchmearPriority(winningSet, 'trump', fullHand)
            if (pick) return pick.id
          } else {
            // Must-follow non-called fail; only fail-suit winners
            if (potentialOppsRemaining === 0) {
              const pick = pickBySchmearPriority(winningSet, 'fail', fullHand)
              if (pick) return pick.id
            }
            // potentialOppsRemaining > 0 → fall through (opponent could trump over)
          }
        }
      }
    }
    // Trump in to contest a picker-team-winning fail-led trick. Goal: capture
    // the trick and accumulate card points via schmear priority. The picker-
    // team-winning gate naturally excludes the case where another opponent has
    // already trumped in (then the bot's teammate is winning, handled above).
    //
    // Predicted-win extension: when the called suit was led, the called card
    // has not yet been played this trick (`partnerRevealed` engine flag), and
    // no trump has been played in this trick, the partner (ace call) or picker
    // (ten/king call) is forced to play the called card later this trick — the
    // picker team will take the trick. Treat that as a picker-team win for
    // trump-in purposes. The no-trump guard avoids firing when a fellow opponent
    // has already trumped in (their trump beats the forced card, so the picker
    // team will not win).
    //
    // Card choice: schmear priority (A/10/K before pips; Js/Qs reserved) on the
    // filtered set of trump that can beat the current winner. This applies
    // uniformly — whether the partner was unrevealed at trick start, revealed
    // mid-trick, or the picker won via a different fail — because the principle
    // is the same: when your trump takes the trick, maximize the points captured
    // while preserving your strongest trump for future battles.
    if (!isTrump(currentTrick[0].card)) {
      const winner = currentWinner(currentTrick)
      const deducedForPredicted = rv.resolvedPartner
      const pickerTeamWinning = winner && (winner.userId === picker || winner.userId === deducedForPredicted)
      const { calledSuit, partnerRevealed } = view
      const calledSuitLedUnrevealed = !partnerRevealed && !!calledSuit && ledSuit === calledSuit
      const pickerTeamWillWin = calledSuitLedUnrevealed && noTrumpPlayedYet
      if (pickerTeamWinning || pickerTeamWillWin) {
        const trumpCards = realCards.filter(c => isTrump(c))
        if (trumpCards.length > 0) {
          const fullHand = view.hands[userId] ?? []
          const winningTrump = trumpCards.filter(card =>
            currentTrick.every(play => beats(card, play.card, ledSuit))
          )
          if (winningTrump.length > 0)
            return (pickBySchmearPriority(winningTrump, 'trump', fullHand) ?? lowestCard(winningTrump)).id
          // No trump can beat the current winner — fall through to lowestCard
        }
      }
    }
    // On a trump-led trick, shed the weakest trump (highest rank index)
    // rather than the cheapest by points, to preserve tactically stronger trump.
    if (ledSuit === 'T') {
      const weak = weakestTrump(realCards)
      if (weak) return weak.id
    }
    return lowestCard(realCards).id
  }
}
