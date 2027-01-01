import { describe, test, expect } from 'vitest'
import {
  firstLeadWait, firstLeadView, noteWaitStart, noteAtTable, noteCrack,
} from '../../functions/api/_firstLead.js'

const T = 1_800_000_000_000
const person = (id, patch = {}) => ({ user_id: id, is_bot: 0, bot_type: null, stand_in: null, ...patch })
const bot = id => ({ user_id: id, is_bot: 1, bot_type: 'play', stand_in: null })
const SEATS = [person(1), person(2), bot(3), bot(4), bot(5)]
const ALONE = [person(1), bot(2), bot(3), bot(4), bot(5)]

// Bot 3 picked first and leads; nobody else has had a turn.
const hand = (firstLead, patch = {}) => ({
  phase: 'playing', pickOrder: ['3', '4', '5', '1', '2'], pickIndex: 0, picker: '3', currentLeader: '3',
  tricks: [], currentTrick: [], crackState: null, firstLead: { since: T, ...firstLead }, ...patch,
})
const waitAt = (ms, state, seats = SEATS) => firstLeadWait(state, seats, T + ms, false)
const msLeftAt = (ms, state, seats) => waitAt(ms, state, seats).msLeft

describe('how long a bot waits before the first lead', () => {
  test('until 10 seconds after the last person reached the table', () => {
    const state = hand({ seen: { 1: T, 2: T + 12000 } })
    expect(msLeftAt(12000, state)).toBe(10000)
    expect(msLeftAt(22000, state)).toBe(0)
  })

  test('a late arrival still gets the full 10 seconds', () => {
    const state = hand({ seen: { 1: T, 2: T + 29000 } })
    expect(msLeftAt(30000, state)).toBe(9000)
    expect(msLeftAt(39000, state)).toBe(0)
  })

  test('someone who never arrives is waited for 30 seconds', () => {
    const state = hand({ seen: { 1: T } })
    expect(waitAt(20000, state)).toEqual({ msLeft: 10000, unseen: ['2'] })
    expect(waitAt(30000, state)).toEqual({ msLeft: 0, unseen: ['2'] })
  })

  test('nobody is waited for once every person has picked or passed', () => {
    const state = hand({}, { pickOrder: ['3', '1', '2', '4', '5'], pickIndex: 2, picker: '2' })
    expect(waitAt(0, state)).toBeNull()
  })

  test('only the person who has not had a turn counts', () => {
    const state = hand({ seen: { 2: T } }, { pickOrder: ['3', '1', '4', '5', '2'], pickIndex: 2, picker: '4' })
    expect(waitAt(0, state)).toEqual({ msLeft: 10000, unseen: [] })
  })

  test('alone with bots, the 10 seconds start when the summary is closed', () => {
    expect(msLeftAt(119000, hand({}), ALONE)).toBe(0)
    expect(msLeftAt(120000, hand({ seen: { 1: T + 120000 } }), ALONE)).toBe(10000)
  })

  test('someone who left or was replaced is not waited for', () => {
    const seats = [person(1), person(2, { stand_in: 'replaced' }), bot(3), bot(4), bot(5)]
    expect(waitAt(0, hand({ seen: { 1: T } }), seats)).toEqual({ msLeft: 10000, unseen: [] })
  })

  test('a stand-in bot that leads waits too', () => {
    const seats = [person(1), person(2), person(3, { stand_in: 'left' }), bot(4), bot(5)]
    expect(msLeftAt(0, hand({}), seats)).toBe(30000)
  })
})

describe('after a crack', () => {
  const cracked = (at, firstLead, patch) => hand({ ...firstLead, crackedAt: T + at }, { crackState: 'cracked', crackerId: '1', ...patch })

  test('the bot waits 10 more seconds', () => {
    const state = cracked(8000, { seen: { 1: T, 2: T } })
    expect(msLeftAt(8000, state)).toBe(10000)
    expect(msLeftAt(18000, state)).toBe(0)
  })

  test('someone still on the summary keeps their 30 seconds', () => {
    expect(waitAt(12000, cracked(2000, { seen: { 1: T } }))).toEqual({ msLeft: 18000, unseen: ['2'] })
  })

  test('the one who cracked is not waited for', () => {
    expect(waitAt(2000, cracked(2000, { seen: { 2: T } }))).toEqual({ msLeft: 10000, unseen: [] })
  })

  test('the 10 seconds hold even if nobody is left who has not had a turn', () => {
    const seats = [person(1, { stand_in: 'left' }), person(2), bot(3), bot(4), bot(5)]
    const state = cracked(5000, {}, { pickOrder: ['3', '2', '4', '5', '1'], pickIndex: 2, picker: '4' })
    expect(waitAt(5000, state, seats)).toEqual({ msLeft: 10000, unseen: [] })
  })

  test('there is no wait when no other person is playing', () => {
    expect(waitAt(0, cracked(0, {}), ALONE)).toBeNull()
  })

  test('a crack from before its time was stored does not break the count', () => {
    const state = hand({}, { crackState: 'cracked', crackerId: '1' })
    expect(msLeftAt(0, state)).toBe(30000)
  })
})

describe('no wait', () => {
  test.each([
    ['in a Leaster', { isLeaster: true }],
    ['after a recrack', { crackState: 'recracked' }],
    ['in a hand with no stored start', { firstLead: undefined }],
    ['when only a crack was stored', { firstLead: { crackedAt: T } }],
    ['when a person leads', { currentLeader: '1' }],
    ['once a card lies on the table', { currentTrick: [{ userId: '3' }] }],
    ['after the first trick', { tricks: [{}] }],
    ['while picking', { phase: 'picking' }],
  ])('%s', (_, patch) => {
    expect(waitAt(0, hand({}, patch))).toBeNull()
  })

  test('in a test game', () => {
    expect(firstLeadWait(hand({}), SEATS, T, true)).toBeNull()
  })
})

describe('what is stored', () => {
  test('the first report counts, and the state given is not changed', () => {
    const before = { firstLead: { since: T } }
    const once = noteAtTable(before, '1', T + 1000)
    expect(noteAtTable(once, '1', T + 9000).firstLead.seen).toEqual({ 1: T + 1000 })
    expect(before).toEqual({ firstLead: { since: T } })
  })

  test('the wait starts once, also after a crack was noted', () => {
    const cracked = noteCrack({}, T)
    expect(noteWaitStart(noteWaitStart(cracked, T + 5), T + 9).firstLead).toEqual({ crackedAt: T, since: T + 5 })
  })
})

describe('what a player is told', () => {
  test('the time left, and only whether the table waits for them', () => {
    const state = hand({ seen: { 1: T } })
    expect(firstLeadView(state, SEATS, '2', T, false)).toEqual({ msLeft: 30000, waitsForYou: true })
    for (const id of ['1', '3', '99']) {
      expect(firstLeadView(state, SEATS, id, T, false)).toEqual({ msLeft: 30000, waitsForYou: false })
    }
  })

  test('nothing when there is no wait', () => {
    expect(firstLeadView(hand({}, { isLeaster: true }), SEATS, '2', T, false)).toBeNull()
  })
})
