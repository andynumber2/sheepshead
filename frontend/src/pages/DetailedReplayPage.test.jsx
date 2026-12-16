import { describe, test, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import DetailedReplayPage, { describePlay } from './DetailedReplayPage.jsx'
import { api } from '../lib/api.js'
import { dealHand } from '../../../shared/gameEngine.js'

vi.mock('../lib/api.js', () => ({
  api: { recap: { getDigest: vi.fn(), getActions: vi.fn() } },
}))

const players = [{ userId: '1', username: 'sam' }]

describe('describePlay: blitz', () => {
  const blitz = (payload) => ({ type: 'blitz', user_id: 1, payload_json: payload ? JSON.stringify(payload) : null })

  test('names the declared blitz', () => {
    expect(describePlay(blitz({ type: 'black' }), players)).toBe('sam Black Blitzed')
    expect(describePlay(blitz({ type: 'red' }), players)).toBe('sam Red Blitzed')
    expect(describePlay(blitz({ type: 'johnny' }), players)).toBe('sam Johnny Blitzed')
  })

  test('a null payload gives a plain blitz', () => {
    expect(describePlay(blitz(null), players)).toBe('sam blitzed')
  })

  test('an unknown blitz type gives a plain blitz', () => {
    expect(describePlay(blitz({ type: 'purple' }), players)).toBe('sam blitzed')
  })
})

describe('DetailedReplayPage: misdeal hand', () => {
  test('shows every dealt hand with no error and no defender label', async () => {
    const ids = ['1', '2', '3', '4', '5']
    const deal = { ...dealHand(ids, 0, 2, 1), phase: 'misdeal', misdeal: { userId: '3', redealAt: 1000 } }
    const dealt = {}
    for (const id of ids) dealt[id] = deal.hands[id].map(c => c.id)
    const fivePlayers = ids.map((userId, seat) => ({ userId, username: `player${userId}`, seat, isBot: false }))
    api.recap.getDigest.mockResolvedValue({
      gameId: 7, handNumber: 2, variant: 'misdeal', callMode: null, players: fivePlayers,
      misdeal: { userId: '3' }, dealt, blind: deal.blind.map(c => c.id),
      picker: null, partner: null, calledCard: null, pickerBuried: null, tricks: [], scores: [],
    })
    api.recap.getActions.mockResolvedValue({ actions: [{ seq: 0, type: 'deal', userId: null, payload: deal }] })

    const { container } = render(<DetailedReplayPage gameId={7} handNumber={2} onNavigate={() => {}} />)
    await screen.findAllByText('player3')
    const shown = [...container.querySelectorAll('.replay-mini-card')].map(c => c.textContent).sort()
    expect(shown).toEqual(ids.flatMap(id => dealt[id]).sort())
    expect(screen.queryByText('defender')).toBeNull()
    expect(screen.queryByText(/not available|Failed/)).toBeNull()
    expect(container.querySelector('.replay-trick-zone')).toBeNull()
  })

  test('a schwanzer hand, also without tricks, keeps its trick area', async () => {
    const ids = ['1', '2', '3', '4', '5']
    const deal = dealHand(ids, 0, 2, 1)
    const dealt = {}
    for (const id of ids) dealt[id] = deal.hands[id].map(c => c.id)
    const fivePlayers = ids.map((userId, seat) => ({ userId, username: `player${userId}`, seat, isBot: false }))
    api.recap.getDigest.mockResolvedValue({
      gameId: 7, handNumber: 2, variant: 'schwanzer', callMode: null, players: fivePlayers,
      dealt, blind: deal.blind.map(c => c.id),
      picker: null, partner: null, calledCard: null, pickerBuried: null, tricks: [], scores: [],
    })
    api.recap.getActions.mockResolvedValue({ actions: [{ seq: 0, type: 'deal', userId: null, payload: deal }] })

    const { container } = render(<DetailedReplayPage gameId={7} handNumber={2} onNavigate={() => {}} />)
    await screen.findAllByText('player3')
    expect(container.querySelector('.replay-trick-zone')).toBeTruthy()
  })
})
