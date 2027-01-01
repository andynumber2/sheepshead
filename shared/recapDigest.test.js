import { describe, it, expect } from 'vitest'
import { buildHandDigest } from './recapDigest.js'
import { dealHand } from './gameEngine.js'

function dealAction(state) {
  return { type: 'deal', user_id: null, payload_json: JSON.stringify(state), seq: 0 }
}

function action(type, userId, payload, seq) {
  return {
    type,
    user_id: userId ? Number(userId) : null,
    payload_json: payload ? JSON.stringify(payload) : null,
    seq,
  }
}

const PLAYERS = [
  { userId: '1', username: 'Andy', seat: 0, isBot: false },
  { userId: '2', username: 'Bot-Lou', seat: 1, isBot: true },
  { userId: '3', username: 'Bot-Mary', seat: 2, isBot: true },
  { userId: '4', username: 'Bot-Tom', seat: 3, isBot: true },
  { userId: '5', username: 'Bot-Pat', seat: 4, isBot: true },
]

describe('buildHandDigest — Normal variant', () => {
  it('returns metadata and dealt hands from a deal-only action list', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    const actions = [dealAction(initial)]
    const digest = buildHandDigest(actions, PLAYERS, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 })

    expect(digest.variant).toBe('normal')
    expect(digest.handNumber).toBe(1)
    expect(digest.picker).toBeNull()
    expect(digest.partner).toBeNull()
    expect(digest.blind).toHaveLength(2)
    expect(digest.blind.every(id => typeof id === 'string')).toBe(true)
    expect(digest.dealt['1']).toHaveLength(6)
    expect(digest.tricks).toEqual([])
    expect(digest.players).toEqual(PLAYERS)
  })

  it('populates picker for a completed normal hand', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    const pickerId = initial.pickOrder[0]
    const actions = [
      dealAction(initial),
      action('pick', pickerId, null, 1),
    ]
    const digest = buildHandDigest(actions, PLAYERS, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 })
    expect(digest.picker).toEqual({ userId: pickerId })
  })

  it('flattens all 6 tricks with winners and card points into the digest', () => {
    // Integration-style: build a state with tricks pre-populated, serialize as the deal payload.
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    initial.picker = '1'
    initial.partner = '2'
    initial.calledAce = { suit: 'C', aceId: 'AC' }
    initial.callMode = 'ace'
    initial.buried = [{ id: 'X1', suit: 'C', rank: '7', points: 0 }, { id: 'X2', suit: 'D', rank: '8', points: 0 }]
    initial.tricks = Array.from({ length: 6 }, () => ({
      leader: '1',
      plays: [
        { userId: '1', card: { id: 'T1', suit: 'C', rank: '9', points: 0 } },
        { userId: '2', card: { id: 'T2', suit: 'C', rank: '10', points: 10 } },
        { userId: '3', card: { id: 'T3', suit: 'C', rank: 'K', points: 4 } },
        { userId: '4', card: { id: 'T4', suit: 'C', rank: '8', points: 0 } },
        { userId: '5', card: { id: 'T5', suit: 'C', rank: 'A', points: 11 } },
      ],
      winner: '5',
    }))
    initial.phase = 'complete'
    const actions = [dealAction(initial)]
    const digest = buildHandDigest(actions, PLAYERS, { 1: -2, 2: -1, 3: 1, 4: 1, 5: 1 })

    expect(digest.tricks).toHaveLength(6)
    expect(digest.tricks[0].plays).toHaveLength(5)
    expect(digest.tricks[0].winnerUserId).toBe('5')
    expect(digest.tricks[0].cardPoints).toBe(25)
    expect(digest.picker.userId).toBe('1')
    expect(digest.partner.userId).toBe('2')
    expect(digest.calledCard).toBe('AC')
    expect(digest.pickerBuried).toEqual(['X1', 'X2'])
    expect(digest.scores).toContainEqual({ userId: '1', cardPoints: expect.any(Number), scoreDelta: -2 })
  })
})

describe('buildHandDigest — Schwanzer variant', () => {
  it('sets variant to schwanzer and returns empty tricks', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    initial.phase = 'no_pick'

    const actions = [
      { type: 'deal', user_id: null, payload_json: JSON.stringify(initial), seq: 0 },
      { type: 'schwanzer_score', user_id: null, payload_json: null, seq: 1 },
    ]
    const digest = buildHandDigest(actions, PLAYERS, { 1: 1, 2: 1, 3: 1, 4: -4, 5: 1 })

    expect(digest.variant).toBe('schwanzer')
    expect(digest.tricks).toEqual([])
    expect(digest.picker).toBeNull()
    expect(digest.blind).toEqual(initial.blind.map(c => c.id))
    expect(digest.pickerBuried).toBeNull()
    expect(digest.dealt['1']).toHaveLength(6)
    expect(digest.scores.find(s => s.userId === '4').scoreDelta).toBe(-4)
  })

  it('carries the result, with every player\'s Schwanzer points', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    initial.phase = 'no_pick'
    const actions = [
      { type: 'deal', user_id: null, payload_json: JSON.stringify(initial), seq: 0 },
      { type: 'schwanzer_score', user_id: null, payload_json: null, seq: 1 },
    ]
    const { result } = buildHandDigest(actions, PLAYERS, {}, 'schwanzer')
    expect(result.kind).toBe('schwanzer')
    expect(Object.keys(result.schwanzerPoints)).toHaveLength(5)
    expect(result.points).toBe(Math.max(...Object.values(result.schwanzerPoints)))
  })
})

describe('buildHandDigest — Leaster variant', () => {
  it('sets variant to leaster and nulls picker/partner/blind', () => {
    // Simulate a completed leaster hand: all players passed, setup_leaster ran,
    // tricks were played. We inject isLeaster directly into the deal payload to
    // match the state that setup_leaster would have produced, avoiding engine
    // phase-assertion issues in the replay path (pass() requires phase='picking').
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    initial.isLeaster = true
    initial.phase = 'playing'
    initial.tricks = []  // no tricks yet

    const actions = [
      { type: 'deal', user_id: null, payload_json: JSON.stringify(initial), seq: 0 },
    ]
    const digest = buildHandDigest(actions, PLAYERS, { 1: -1, 2: -1, 3: -1, 4: -1, 5: 4 })

    expect(digest.variant).toBe('leaster')
    expect(digest.picker).toBeNull()
    expect(digest.partner).toBeNull()
    expect(digest.calledCard).toBeNull()
    expect(digest.blind).toBeNull()
    expect(digest.pickerBuried).toBeNull()
  })
})

// Regression coverage for #143: a human player who left a game used to vanish
// from the recap because the endpoint sourced its `players` array from the live
// game_players roster (which DELETEs on leave). The fix routes that read through
// the per-hand hand_players snapshot, so the endpoint now always supplies the
// full historical roster. This repo has no D1 / Pages Functions integration
// harness, so the SQL swap itself can't be exercised here — these tests pin the
// contract the endpoint now must satisfy: given the historical roster, the
// digest must include every participant with correct per-user attribution.
describe('buildHandDigest — #143 historical roster contract', () => {
  it('attributes every trick play to its user when the full roster is supplied', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    initial.picker = '1'
    initial.partner = '2'
    initial.calledAce = { suit: 'C', aceId: 'AC' }
    initial.callMode = 'ace'
    initial.buried = [
      { id: 'X1', suit: 'C', rank: '7', points: 0 },
      { id: 'X2', suit: 'D', rank: '8', points: 0 },
    ]
    initial.tricks = [
      {
        leader: '1',
        plays: [
          { userId: '1', card: { id: 'T1', suit: 'C', rank: '9', points: 0 } },
          { userId: '2', card: { id: 'T2', suit: 'C', rank: '10', points: 10 } },
          { userId: '3', card: { id: 'T3', suit: 'C', rank: 'K', points: 4 } },
          { userId: '4', card: { id: 'T4', suit: 'C', rank: '8', points: 0 } },
          { userId: '5', card: { id: 'T5', suit: 'C', rank: 'A', points: 11 } },
        ],
        winner: '5',
      },
    ]
    initial.phase = 'complete'
    const actions = [dealAction(initial)]
    const digest = buildHandDigest(actions, PLAYERS, { 1: -2, 2: -1, 3: 1, 4: 1, 5: 1 })

    expect(digest.players).toEqual(PLAYERS)
    expect(digest.scores).toHaveLength(5)
    for (const p of PLAYERS) {
      const entry = digest.scores.find(s => s.userId === p.userId)
      expect(entry, `missing score entry for ${p.username}`).toBeDefined()
      expect(Number.isFinite(entry.cardPoints)).toBe(true)
    }
    // User '1' picked and buried — must receive the buried cards' points.
    const picker = digest.scores.find(s => s.userId === '1')
    expect(picker.cardPoints).toBe(0)
    // User '5' won the trick (25 card points).
    const winner = digest.scores.find(s => s.userId === '5')
    expect(winner.cardPoints).toBe(25)
  })
})

describe('buildHandDigest: no_pick variant (#216)', () => {
  function passActions(initial) {
    const acts = [dealAction(initial)]
    initial.pickOrder.forEach((uid, i) => acts.push(action('pass', uid, null, i + 1)))
    return acts
  }

  it('uses the stored variant and hides blind and buried cards', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    const digest = buildHandDigest(passActions(initial), PLAYERS, {}, 'no_pick')
    expect(digest.variant).toBe('no_pick')
    expect(digest.blind).toBeNull()
    expect(digest.pickerBuried).toBeNull()
    expect(digest.tricks).toEqual([])
  })

  it('still detects the variant when none is passed', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    const digest = buildHandDigest([dealAction(initial)], PLAYERS, {})
    expect(digest.variant).toBe('normal')
    const viaNull = buildHandDigest([dealAction(initial)], PLAYERS, {}, null)
    expect(viaNull.variant).toBe('normal')
  })
})

describe('buildHandDigest: misdeal variant', () => {
  function misdealDeal() {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    return { ...initial, phase: 'misdeal', misdeal: { userId: '3', redealAt: 1000 } }
  }

  it('gives the misdealt player, every dealt hand, the blind, and no tricks', () => {
    const initial = misdealDeal()
    const digest = buildHandDigest([dealAction(initial)], PLAYERS, {}, 'misdeal')
    expect(digest.variant).toBe('misdeal')
    expect(digest.misdeal).toEqual({ userId: '3' })
    for (const p of PLAYERS) {
      expect(digest.dealt[p.userId]).toEqual(initial.hands[p.userId].map(c => c.id))
    }
    expect(digest.blind).toEqual(initial.blind.map(c => c.id))
    expect(digest.tricks).toEqual([])
    expect(digest.pickerBuried).toBeNull()
    expect(digest.picker).toBeNull()
  })

  it('is null for the other variants', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 0, 1, 1)
    for (const variant of ['normal', 'no_pick', 'leaster', 'schwanzer']) {
      expect(buildHandDigest([dealAction(initial)], PLAYERS, {}, variant).misdeal).toBeNull()
    }
    for (const variant of ['no_pick', 'misdeal']) {
      const misdeal = { userId: '1' }
      expect(buildHandDigest([dealAction({ ...initial, misdeal })], PLAYERS, {}, variant).result).toBeNull()
    }
    expect(buildHandDigest([dealAction(initial)], PLAYERS, {}).misdeal).toBeNull()
  })
})

describe('buildHandDigest: the under card', () => {
  const card = id => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) })
  const cards = text => text.split(' ').map(card)

  it('finds the action that played it, which names it only as UNDER_CARD', () => {
    const initial = dealHand(['1', '2', '3', '4', '5'], 4, 1, 1)
    initial.phase = 'picking'
    initial.misdeal = null
    initial.blind = cards('QH 10D')
    const hands = ['QC JD AD 10S KS 9D', 'QS JC 9H 8H KC 7C', 'QD 7D AC 9C KH 8S', 'JS 8D AH 10C 9S 7H', 'JH KD AS 10H 8C 7S']
    hands.forEach((hand, i) => { initial.hands[String(i + 1)] = cards(hand) })
    const digest = buildHandDigest([
      dealAction(initial),
      action('pick', '1', null, 1),
      action('bury', '1', { cardIds: ['10S', 'KS'] }, 2),
      action('call_ace_under', '1', { suit: 'C', underCardId: '9D' }, 3),
      action('play_card', '1', { cardId: 'UNDER_CARD' }, 4),
      action('play_card', '2', { cardId: 'KC' }, 5),
      action('play_card', '3', { cardId: 'AC' }, 6),
      action('play_card', '4', { cardId: '10C' }, 7),
      action('play_card', '5', { cardId: '8C' }, 8),
    ], PLAYERS, {})
    expect(digest.tricks[0].plays[0]).toEqual({ userId: '1', card: '9D', seq: 4, under: true })
    expect(digest.tricks[0].plays[1]).toEqual({ userId: '2', card: 'KC', seq: 5 })
  })
})
