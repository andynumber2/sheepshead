import { describe, it, expect } from 'vitest'
import { replayActions } from './actionReplay.js'
import { dealHand, pick, bury, pass, setupLeaster, playCard, currentPlayer } from './gameEngine.js'

const c = (rank, suit) => ({ id: `${rank}${suit}`, rank, suit })

describe('replayActions', () => {
  it('throws if no actions provided', () => {
    expect(() => replayActions([])).toThrow('no actions provided')
  })

  it('throws if first action is not deal', () => {
    expect(() => replayActions([{ type: 'pick', user_id: 1, payload_json: null }])).toThrow('first action must be type=deal')
  })

  it('returns initial state for deal-only action list', () => {
    const playerIds = ['1', '2', '3', '4', '5']
    const initial = dealHand(playerIds, 0, 1, 1)
    const actions = [{ type: 'deal', user_id: null, payload_json: JSON.stringify(initial) }]
    const result = replayActions(actions)
    expect(result.phase).toBe('picking')
    expect(result.handNumber).toBe(1)
    expect(result.dealerSeat).toBe(0)
  })

  describe('blitz replay', () => {
    function blitzActions(payload_json) {
      const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
      const pickerId = initial.pickOrder[0]
      initial.potentialBlitzes = [
        { userId: pickerId, type: 'black' },
        { userId: pickerId, type: 'johnny' },
      ]
      return [
        { type: 'deal', user_id: null, payload_json: JSON.stringify(initial) },
        { type: 'blitz', user_id: Number(pickerId), payload_json },
      ]
    }

    it('replays the declared blitz type', () => {
      const result = replayActions(blitzActions('{"type":"johnny"}'))
      expect(result.blitzes[0].type).toBe('johnny')
    })

    it('replays a blitz recorded without a type', () => {
      const result = replayActions(blitzActions(null))
      expect(result.blitzes[0].type).toBe('black')
    })
  })

  it('replays a pick action', () => {
    const playerIds = ['1', '2', '3', '4', '5']
    const initial = dealHand(playerIds, 0, 1, 1)
    const pickerId = initial.pickOrder[0]
    const actions = [
      { type: 'deal', user_id: null, payload_json: JSON.stringify(initial) },
      { type: 'pick', user_id: Number(pickerId), payload_json: null },
    ]
    const result = replayActions(actions)
    expect(result.phase).toBe('burying')
    expect(result.picker).toBe(pickerId)
  })

  it('produces the same state as direct engine calls through pick and bury', () => {
    const playerIds = ['1', '2', '3', '4', '5']
    const initial = dealHand(playerIds, 0, 1, 1)
    const pickerId = initial.pickOrder[0]

    // Fixed cards: a random deal can give the picker fail aces or tens they may not bury.
    initial.hands[pickerId] = [c('Q','C'), c('J','C'), c('K','D'), c('9','C'), c('8','C'), c('7','H')]
    initial.blind = [c('9','H'), c('8','S')]

    // Direct engine path
    let direct = pick(initial, pickerId)
    const cardIdsToBury = direct.hands[pickerId].slice(0, 2).map(c => c.id)
    direct = bury(direct, pickerId, cardIdsToBury)

    // Replay path
    const actions = [
      { type: 'deal',    user_id: null,             payload_json: JSON.stringify(initial) },
      { type: 'pick',    user_id: Number(pickerId), payload_json: null },
      { type: 'bury',    user_id: Number(pickerId), payload_json: JSON.stringify({ cardIds: cardIdsToBury }) },
    ]
    const replayed = replayActions(actions)

    expect(replayed.phase).toBe('calling')
    expect(replayed.picker).toBe(pickerId)
    expect(replayed.hands[pickerId]).toHaveLength(6)
    expect(replayed.buried).toEqual(direct.buried)
  })

  it('throws on unknown action type', () => {
    const playerIds = ['1', '2', '3', '4', '5']
    const initial = dealHand(playerIds, 0, 1, 1)
    const actions = [
      { type: 'deal',    user_id: null, payload_json: JSON.stringify(initial) },
      { type: 'unknown', user_id: 1,   payload_json: null },
    ]
    expect(() => replayActions(actions)).toThrow("unknown action type 'unknown'")
  })

  it('awards leasterBlind to the last trick winner in leaster via play_card replay', () => {
    const playerIds = ['1', '2', '3', '4', '5']
    const initial = dealHand(playerIds, 0, 1, 1)

    // All players pass to reach no_pick phase
    let direct = initial
    for (const pid of initial.pickOrder) {
      direct = pass(direct, pid)
    }
    // Transition to leaster
    direct = setupLeaster(direct)

    // Helper: pick a valid card for the current player (follows suit if required)
    function pickValidCard(state) {
      const uid = currentPlayer(state)
      const hand = state.hands[uid]
      const trick = state.currentTrick
      if (trick.length === 0) {
        // Leader may play any card
        return { userId: uid, card: hand[0] }
      }
      const ledCard = trick[0].card
      const ledSuit = (ledCard.rank === 'Q' || ledCard.rank === 'J' || ledCard.suit === 'D')
        ? 'T'
        : ledCard.suit
      const matching = hand.filter(c => {
        const s = (c.rank === 'Q' || c.rank === 'J' || c.suit === 'D') ? 'T' : c.suit
        return s === ledSuit
      })
      return { userId: uid, card: matching.length > 0 ? matching[0] : hand[0] }
    }

    // Play all 6 tricks via direct engine calls, collecting card plays
    const trickPlays = []
    for (let i = 0; i < 30; i++) {
      const { userId, card } = pickValidCard(direct)
      trickPlays.push({ userId, cardId: card.id })
      direct = playCard(direct, userId, card.id)
      if (i === 4) {
        // Trick 1 is complete, but the blind is held until the last trick
        expect(direct.leasterBlind).toHaveLength(2)
        expect(direct.tricks[0].plays).toHaveLength(5)
      }
    }

    // Build replay actions: deal, 5 passes, setup_leaster, 30 play_cards
    const actions = [
      { type: 'deal', user_id: null, payload_json: JSON.stringify(initial) },
      ...initial.pickOrder.map(pid => ({ type: 'pass', user_id: Number(pid), payload_json: null })),
      { type: 'setup_leaster', user_id: null, payload_json: null },
      ...trickPlays.map(({ userId, cardId }) => ({
        type: 'play_card',
        user_id: Number(userId),
        payload_json: JSON.stringify({ cardId }),
      })),
    ]
    const replayed = replayActions(actions)

    // leasterBlind should be empty: awarded to the last trick winner
    expect(replayed.leasterBlind).toHaveLength(0)
    expect(replayed.tricks).toHaveLength(6)
    expect(replayed.phase).toBe('scoring')
    // Only the last trick holds the blind (5 cards + 2 blind cards)
    expect(replayed.tricks[0].plays).toHaveLength(5)
    expect(replayed.tricks[5].plays).toHaveLength(7)
    expect(replayed.tricks[5].plays.slice(5).every(p => p.userId === replayed.tricks[5].winner)).toBe(true)
    // State should match direct engine result
    expect(replayed.tricks).toEqual(direct.tricks)
  })
})
