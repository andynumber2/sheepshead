import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import DetailedReplayPage from './DetailedReplayPage.jsx'
import { describePlay } from '../recap/describePlay.js'
import { api } from '../lib/api.js'
import { dealHand } from '../../../shared/gameEngine.js'
import { FakeGame, PICK_DEAL, UNDER_DEAL } from '../game/testGames.js'

const plain = text => text.replace(/\uFE0E/g, '').replace('♣', 'C').replace('♠', 'S').replace('♥', 'H').replace('♦', 'D')

vi.mock('../lib/api.js', () => ({
  api: { recap: { getDigest: vi.fn(), getActions: vi.fn() } },
}))

const players = [{ userId: '1', username: 'sam' }]

describe('describePlay: everything else a hand can hold', () => {
  test.each([
    ['call_ace_under', 'sam called ace and placed a card under'], ['go_alone', 'sam is going alone'], ['crack', 'sam cracked'], ['recrack', 'sam recracked'],
  ])('%s', (type, text) => { expect(describePlay({ type, user_id: 1 }, players)).toBe(text) })
  test.each([['setup_leaster', 'everyone passed'], ['schwanzer_score', 'everyone passed']])('%s', (type, text) => {
    expect(describePlay({ type, user_id: null }, players)).toBe(text)
  })
})

test('describePlay: the under card is named, any other card is just played', () => {
  const play = cardId => ({ type: 'play_card', user_id: 1, payload_json: JSON.stringify({ cardId }) })
  expect(describePlay(play('UNDER_CARD'), players)).toBe('sam played the under card')
  expect(describePlay(play('KH'), players)).toBe('sam played')
})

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
  test('shows every dealt hand with no error and no place for cards', async () => {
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
    const shown = [...container.querySelectorAll('.hands-list .tile')].map(c => plain(c.textContent)).sort()
    expect(shown).toEqual(ids.flatMap(id => dealt[id]).sort())
    expect(screen.queryByText(/not available|Failed/)).toBeNull()
    expect(container.querySelector('.slot')).toBeNull()
  })

  test('a schwanzer hand, also without tricks, shows the table', async () => {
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
    expect(container.querySelector('.table')).toBeTruthy()
  })
})

describe('DetailedReplayPage: a played hand', () => {
  async function show(startSeq = null) {
    const game = new FakeGame({ deal: PICK_DEAL })
    game.alwaysPicks = 1
    game.stepUntil(g => g.lastHand === 1)
    api.recap.getDigest.mockResolvedValue(game.digest(1))
    api.recap.getActions.mockResolvedValue(game.replay(1))
    const view = render(<DetailedReplayPage gameId={7} handNumber={1} startSeq={startSeq} onNavigate={() => {}} />)
    await screen.findByText(/^Action [0-9]+ of/)
    return { ...view, digest: game.digest(1) }
  }
  const step = name => fireEvent.click(screen.getByRole('button', { name }))
  const onTable = c => [...c.querySelectorAll('.table .card')].length

  test('uses the same table as the game, and steps through it', async () => {
    const { container, digest } = await show()
    expect(container.querySelectorAll('.table .seat')).toHaveLength(5)
    expect(onTable(container)).toBe(0)
    step('Next trick')
    expect(onTable(container)).toBe(5)
    expect(container.querySelector('.table .is-winning')).toBeTruthy()
    expect(screen.getByText('Trick 1 of 6')).toBeInTheDocument()
    step('End')
    expect(container.querySelectorAll('.hands-list .is-faded, .hands-list .is-winning')).not.toHaveLength(0)
    step('Start')
    expect(onTable(container)).toBe(0)
    expect(digest.tricks).toHaveLength(6)
  })

  test('says what was called, once it was called', async () => {
    await show()
    expect(screen.queryByText('Called:')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'End' }))
    expect(screen.getByText(/^Called:/)).toHaveTextContent('A♣')
  })

  test('the under card is face up and labelled, on the table and in the hand', async () => {
    const game = new FakeGame({ deal: UNDER_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace_under', 1, { suit: 'C', underCardId: '9D' })
    game.stepUntil(g => g.lastHand === 1)
    const digest = game.digest(1)
    api.recap.getDigest.mockResolvedValue(digest)
    api.recap.getActions.mockResolvedValue(game.replay(1))
    const { seq } = digest.tricks.flatMap(t => t.plays).find(p => p.under)
    const { container } = render(<DetailedReplayPage gameId={7} handNumber={1} startSeq={seq} onNavigate={() => {}} />)
    await screen.findByText(/played the under card$/)
    expect(screen.getByRole('img', { name: '9 of diamonds, under' })).toHaveTextContent('Under')
    const labels = () => [...container.querySelectorAll('.tile-under')].map(el => plain(el.textContent))
    expect(labels()).toEqual(['9DUnder'])
    // Before the call it is a card like any other.
    step('Start')
    expect(labels()).toEqual([])
  })

  test('opens at the play it was linked to', async () => {
    const { container } = await show(5)
    expect(onTable(container)).toBeGreaterThan(0)
  })

  test('auto steps by itself at the chosen speed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await show()
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '2' } })
    step('Auto')
    await act(() => vi.advanceTimersByTimeAsync(260))
    expect(screen.getByText(/^Action [0-9]+ of/)).toHaveTextContent('Action 1 of')
    step('Pause')
    vi.useRealTimers()
  })

  test('the engine state is there but closed, and there is no empty bot box', async () => {
    await show()
    expect(screen.getByText('Engine state').closest('details').open).toBe(false)
    expect(screen.queryByText(/Bot inference/)).toBeNull()
  })
})
