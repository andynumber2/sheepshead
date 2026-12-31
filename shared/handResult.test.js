import { describe, test, expect } from 'vitest'
import { buildHandResult } from './handResult.js'
import { replayActions } from './actionReplay.js'
import {
  dealHand, pick, bury, callAce, callAceUnder, callTen, callKing, goAlone, playCard, crack, recrack, blitz,
  currentPlayer, currentPicker, getPlayerView, resolveLeaster,
} from './gameEngine.js'
import { decideBury, decideCall, decidePlay } from './botStrategy.js'

const IDS = ['1', '2', '3', '4', '5']
const card = id => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) })
const trick = (winner, ids) => ({ leader: winner, winner, plays: ids.map((id, i) => ({ userId: IDS[i], card: card(id) })) })

// A finished normal hand: picker 1, partner 2. Trick points are set by the cards.
function finished(patch = {}) {
  return {
    picker: '1', partner: '2', goingAlone: false, isLeaster: false,
    hands: Object.fromEntries(IDS.map(id => [id, []])),
    pickOrder: IDS, buried: [], blitzes: [], crackState: null,
    doublerMultiplier: 1, handCrackMultiplier: 1, double_on_bump: false, brent_rule: true, log: [],
    tricks: [
      trick('1', ['AC', '10C', 'KC', '9C', '8C']),   // 25
      trick('1', ['AS', '10S', 'KS', '9S', '8S']),   // 25
      trick('2', ['AD', '10D', '9D', '8D', '7D']),   // 21
      trick('2', ['QC', 'QS', 'KD', '7C', '7S']),    // 10
      trick('3', ['AH', '10H', 'KH', '9H', '8H']),   // 25
      trick('3', ['QH', 'QD', 'JC', 'JS', 'JH']),    // 12
    ],
    ...patch,
  }
}
const resultOf = (state, variant = 'normal') => buildHandResult(variant, state)
const reason = (result, kind) => result.stakes.reasons.find(r => r.kind === kind)

describe('a normal hand', () => {
  test('names the winning team and its card points', () => {
    const result = resultOf(finished())
    expect(result).toMatchObject({ kind: 'normal', winnerIds: ['1', '2'], loserIds: ['3', '4', '5'], points: 81, pickerTeamWon: true, alone: false })
    expect(result.stakes).toEqual({ total: 1, reasons: [] })
  })

  test('when the picker team loses, the opponents win with their own points', () => {
    const tricks = finished().tricks.map(t => ({ ...t, winner: '3' }))
    tricks[0].winner = '1'
    const result = resultOf(finished({ tricks, double_on_bump: true }))
    expect(result.winnerIds).toEqual(['3', '4', '5'])
    expect(result.points).toBe(95)
    expect(result.pickerTeamWon).toBe(false)
    expect(reason(result, 'double_on_bump')).toEqual({ kind: 'double_on_bump', times: 2 })
    expect(reason(result, 'schneider')).toEqual({ kind: 'schneider', times: 2 })
    expect(result.stakes.total).toBe(4)
  })

  test('double on the bump is not a reason when the picker team wins', () => {
    expect(reason(resultOf(finished({ double_on_bump: true })), 'double_on_bump')).toBeUndefined()
  })

  test('a crack is a reason; a recrack replaces it', () => {
    expect(resultOf(finished({ crackState: 'cracked', handCrackMultiplier: 2 })).stakes).toEqual({ total: 2, reasons: [{ kind: 'crack', times: 2 }] })
    expect(resultOf(finished({ crackState: 'recracked', handCrackMultiplier: 4 })).stakes).toEqual({ total: 4, reasons: [{ kind: 'recrack', times: 4 }] })
  })

  test('doubler and blitz are reasons', () => {
    const result = resultOf(finished({ doublerMultiplier: 4, blitzes: [{ userId: '1', type: 'black' }] }))
    expect(result.stakes).toEqual({ total: 8, reasons: [{ kind: 'doubler', times: 4 }, { kind: 'blitz', times: 2 }] })
  })

  test('all six tricks is schwarz, not schneider', () => {
    const tricks = finished().tricks.map(t => ({ ...t, winner: '1' }))
    expect(resultOf(finished({ tricks })).stakes).toEqual({ total: 3, reasons: [{ kind: 'schwarz', times: 3 }] })
  })

  test('no tricks for the picker team: the Brent rule shows only when it applied', () => {
    const tricks = finished().tricks.map(t => ({ ...t, winner: '3' }))
    expect(resultOf(finished({ tricks })).brentRule).toBe(true)
    expect(resultOf(finished({ tricks, brent_rule: false })).brentRule).toBe(false)
    expect(resultOf(finished({ tricks, goingAlone: true, partner: null })).brentRule).toBe(false)
  })

  test('alone: one winner, or all four opponents', () => {
    const won = resultOf(finished({ goingAlone: true, partner: null, tricks: finished().tricks.map(t => ({ ...t, winner: '1' })) }))
    expect(won).toMatchObject({ winnerIds: ['1'], alone: true })
    const lost = resultOf(finished({ goingAlone: true, partner: null }))
    expect(lost.winnerIds).toEqual(['2', '3', '4', '5'])
  })
})

describe('hands nobody picked', () => {
  test('a leaster tie on points goes to the player with fewer tricks, as the engine rules', () => {
    // 4 takes one 0-point trick and one 4-point trick; 5 takes one 4-point trick.
    const state = finished({
      isLeaster: true, picker: null, partner: null,
      tricks: [
        trick('4', ['7C', '8C', '9C', '7S', '8S']),
        trick('4', ['KC', '7H', '8H', '9H', '9S']),
        trick('5', ['KS', '7D', '8D', '9D', '7C']),
        trick('1', ['AC', 'AS', 'AH', '10C', '10S']),
        trick('2', ['QC', 'QS', 'QH', 'QD', 'JC']),
        trick('3', ['10H', '10D', 'AD', 'KD', 'KH']),
      ],
    })
    const result = resultOf(state, 'leaster')
    expect(result).toMatchObject({ kind: 'leaster', winnerIds: ['5'], points: 4, pickerTeamWon: null })
    expect(result.winnerIds[0]).toBe(resolveLeaster(structuredClone(state)).winner)
    expect(result.stakes).toEqual({ total: 1, reasons: [] })
  })

  test("a schwanzer gives every player's points and the loser", () => {
    const hands = {
      1: ['QC', 'QS', 'JC', 'AS', '10S', 'KS'],      // 8
      2: ['QH', 'JS', 'AD', '10D', 'AC', '10C'],     // 7
      3: ['QD', 'JH', 'AH', '10H', 'KH', '9H'],      // 5
      4: ['JD', 'KD', '8H', '7H', '9S', '8S'],       // 3
      5: ['9D', '8D', 'KC', '9C', '8C', '7C'],       // 2
    }
    const state = finished({ picker: null, partner: null, tricks: [], hands: Object.fromEntries(Object.entries(hands).map(([id, cards]) => [id, cards.map(card)])) })
    const before = structuredClone(state)
    const result = resultOf(state, 'schwanzer')
    expect(result.schwanzerPoints).toEqual({ 1: 8, 2: 7, 3: 5, 4: 3, 5: 2 })
    expect(result).toMatchObject({ kind: 'schwanzer', loserIds: ['1'], winnerIds: ['2', '3', '4', '5'], points: 8 })
    expect(state).toEqual(before)
  })

  test.each(['no_pick', 'misdeal'])('%s has no result', variant => {
    expect(resultOf(finished(), variant)).toBeNull()
  })
})

// Plays a random hand through the engine the way the server does, keeping the action rows.
function playRandomHand(seed) {
  const settings = { double_on_bump: seed % 2 === 0, brent_rule: seed % 3 !== 0 }
  let state = { ...dealHand(IDS, seed % 5, 1, 2 ** (seed % 3)), ...settings }
  const rows = [{ type: 'deal', user_id: null, payload_json: JSON.stringify(state), seq: 0 }]
  const step = (type, uid, payload, next) => {
    rows.push({ type, user_id: uid, payload_json: payload && JSON.stringify(payload), seq: rows.length })
    state = next
  }
  const uid = currentPicker(state)
  if (seed % 7 === 0 && state.potentialBlitzes?.some(b => b.userId === uid)) {
    const { type } = state.potentialBlitzes.find(b => b.userId === uid)
    step('blitz', uid, { type }, blitz(state, uid, type))
  } else {
    step('pick', uid, null, pick(state, uid))
  }
  const cardIds = decideBury(getPlayerView(state, uid), uid)
  step('bury', uid, { cardIds }, bury(state, uid, cardIds))
  const call = decideCall(getPlayerView(state, uid), uid)
  if (call.type === 'ace') step('call_ace', uid, { suit: call.suit }, callAce(state, uid, call.suit))
  else if (call.type === 'ace_under') step('call_ace_under', uid, { suit: call.suit, underCardId: call.underCardId }, callAceUnder(state, uid, call.suit, call.underCardId))
  else if (call.type === 'ten') step('call_ten', uid, { suit: call.suit }, callTen(state, uid, call.suit))
  else if (call.type === 'king') step('call_king', uid, { suit: call.suit }, callKing(state, uid, call.suit))
  else step('go_alone', uid, null, goAlone(state, uid))
  if (seed % 4 === 1) {
    const opponent = IDS.find(id => id !== state.picker && id !== state.partner)
    step('crack', opponent, null, crack(state, opponent))
    if (seed % 8 === 1) step('recrack', uid, null, recrack(state, uid))
  }
  while (state.phase === 'playing') {
    const player = currentPlayer(state)
    const cardId = decidePlay(getPlayerView(state, player), player)
    step('play_card', player, { cardId }, playCard(state, player, cardId))
  }
  return { rows, state }
}

test('over 200 random hands, the reasons multiply to the stakes the engine paid', () => {
  for (let seed = 0; seed < 200; seed++) {
    const { rows, state } = playRandomHand(seed)
    const result = buildHandResult('normal', replayActions(rows))
    const product = result.stakes.reasons.reduce((n, r) => n * r.times, 1)
    expect(product).toBe(result.stakes.total)
    const smallestScore = Math.min(...Object.values(state.scores).map(Math.abs).filter(n => n > 0))
    expect(result.stakes.total).toBe(smallestScore)
    for (const id of result.winnerIds) expect(state.scores[id]).toBeGreaterThan(0)
  }
})
