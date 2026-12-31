import { describe, test, expect } from 'vitest'
import { resultHeadline, resultReasons, schwanzerRanking, historyLine } from './resultText.js'

const players = ['Andy', 'Emma', 'Oliver', 'Sam', 'Kim'].map((username, i) => ({ userId: String(i + 1), username }))
const normal = (patch = {}) => ({ kind: 'normal', winnerIds: ['1', '3'], loserIds: ['2', '4', '5'], points: 84, pickerTeamWon: true, alone: false, brentRule: false, stakes: { total: 1, reasons: [] }, schwanzerPoints: null, ...patch })
const schwanzer = { kind: 'schwanzer', winnerIds: ['1', '3', '4', '5'], loserIds: ['2'], points: 8, stakes: { total: 1, reasons: [] }, schwanzerPoints: { 1: 3, 2: 8, 3: 2, 4: 7, 5: 5 } }
const headline = (result, viewer = '1') => resultHeadline(result, players, viewer)

describe('resultHeadline', () => {
  test('names the winners, the viewer first as You', () => {
    expect(headline(normal())).toBe('You and Oliver won with 84 points')
    expect(headline(normal(), '3')).toBe('You and Andy won with 84 points')
    expect(headline(normal(), null)).toBe('Andy and Oliver won with 84 points')
    expect(headline(normal({ winnerIds: ['2', '4', '5'], points: 65 }))).toBe('Emma, Sam and Kim won with 65 points')
  })

  test('alone, leaster, and schwanzer each have their own line', () => {
    expect(headline(normal({ winnerIds: ['2'], alone: true, points: 70 }))).toBe('Emma won alone with 70 points')
    expect(headline(normal({ winnerIds: ['1', '3', '4', '5'], alone: true, pickerTeamWon: false, points: 65 }))).toBe('You, Oliver, Sam and Kim won with 65 points')
    expect(headline({ kind: 'leaster', winnerIds: ['2'], points: 12 })).toBe('Emma won the Leaster with 12 points')
    expect(headline(schwanzer)).toBe('Emma loses the Schwanzer with 8 points')
    expect(headline(schwanzer, '2')).toBe('You lose the Schwanzer with 8 points')
  })
})

test('resultReasons lists what multiplied the stakes, and the Brent rule', () => {
  const result = normal({ brentRule: true, stakes: { total: 24, reasons: [{ kind: 'schwarz', times: 3 }, { kind: 'recrack', times: 4 }, { kind: 'double_on_bump', times: 2 }] } })
  expect(resultReasons(result)).toEqual(['Schwarz ×3', 'Recrack ×4', 'Double on the bump ×2', 'Brent rule: only the picker pays'])
  expect(resultReasons(normal())).toEqual([])
})

test("schwanzerRanking has everyone's points, highest first", () => {
  expect(schwanzerRanking(schwanzer, players, '1')).toEqual([
    { userId: '2', name: 'Emma', points: 8 }, { userId: '4', name: 'Sam', points: 7 }, { userId: '5', name: 'Kim', points: 5 },
    { userId: '1', name: 'You', points: 3 }, { userId: '3', name: 'Oliver', points: 2 },
  ])
})

test('a tie for the most Schwanzer points puts the loser first', () => {
  const tie = { ...schwanzer, loserIds: ['4'], schwanzerPoints: { 1: 3, 2: 8, 3: 2, 4: 8, 5: 5 } }
  expect(schwanzerRanking(tie, players, null).slice(0, 2).map(r => r.name)).toEqual(['Sam', 'Emma'])
})

test('historyLine: one line for every kind of hand', () => {
  const line = hand => historyLine({ handNumber: 4, players, ...hand }, '1')
  expect(line({ variant: 'normal', result: normal() })).toBe('Hand 4: You and Oliver won, 84 points')
  expect(line({ variant: 'normal', result: normal({ winnerIds: ['2'], alone: true, points: 70 }) })).toBe('Hand 4: Emma won alone, 70 points')
  expect(line({ variant: 'leaster', result: { kind: 'leaster', winnerIds: ['2'], points: 12 } })).toBe('Hand 4: Emma won the Leaster, 12 points')
  expect(line({ variant: 'schwanzer', result: schwanzer })).toBe("Hand 4: Emma lost the Schwanzer, 8 points to Sam's 7")
  expect(line({ variant: 'no_pick', result: null })).toBe('Hand 4: everyone passed, the next hand is a doubler')
  expect(line({ variant: 'misdeal', result: null })).toBe('Hand 4: misdeal')
  expect(line({ variant: 'normal', result: null })).toBe('Hand 4')
})
