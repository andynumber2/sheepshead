import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: { recap: { getDigest: vi.fn() } },
}))

import RecapPage from './RecapPage.jsx'
import { api } from '../lib/api.js'
import { FakeGame, PICK_DEAL, UNDER_DEAL } from '../game/testGames.js'

const plain = text => text.replace(/\uFE0E/g, '')
const tilesIn = el => [...el.querySelectorAll('.tile')].map(t => plain(t.textContent))
const nav = vi.fn()

async function show(digest) {
  api.recap.getDigest.mockResolvedValue(digest)
  const view = render(<RecapPage gameId="7" handNumber={String(digest.handNumber)} onNavigate={nav} />)
  await screen.findByRole('heading', { name: `Hand ${digest.handNumber} Recap` })
  return view
}
function finished(options = {}, alwaysPicks = 1) {
  const game = new FakeGame({ deal: PICK_DEAL, ...options })
  game.alwaysPicks = alwaysPicks
  return game.stepUntil(g => g.lastHand === 1).digest(1)
}

const players = [
  { userId: '1', username: 'Andy', seat: 0, isBot: false },
  { userId: '2', username: 'Bot-Lou', seat: 1, isBot: true },
]

// Deliberately populated: the sections render only when given data, so empty
// fixtures would pass even if RecapPage rendered them for no_pick.
const noPickDigest = {
  gameId: 7, handNumber: 3, variant: 'no_pick', callMode: null, result: null,
  completedAt: null, players, dealt: {}, blind: ['AC', '7D'], picker: { userId: '1' },
  partner: null, calledCard: null, pickerBuried: ['10H', 'KS'],
  tricks: [{ trickNumber: 1, leaderUserId: '1', winnerUserId: '2', cardPoints: 11, plays: [{ userId: '1', card: 'AS', seq: 5 }, { userId: '2', card: 'QC', seq: 6 }] }],
  scores: [{ userId: '1', cardPoints: 0, scoreDelta: 0 }],
}

test('a hand nobody picked shows the doubler message and no normal-hand section', async () => {
  const { container } = await show(noPickDigest)
  expect(screen.getByText('Everyone passed, the next hand is a doubler')).toBeInTheDocument()
  for (const text of ['Blind (picked up)', 'Picker buried', 'Final']) expect(screen.queryByText(text)).toBeNull()
  expect(container.querySelector('.recap-tricks')).toBeNull()
})

test('a misdeal shows who misdealt, every dealt hand, and the blind, and nothing about play', async () => {
  const digest = {
    gameId: 7, handNumber: 2, variant: 'misdeal', callMode: null, result: null, completedAt: null,
    players: ['Andy', 'Bot-Lou', 'Sam', 'Bot-Tom', 'Bot-Pat'].map((username, seat) => ({ userId: String(seat + 1), username, seat, isBot: false })),
    misdeal: { userId: '3' },
    dealt: { 1: ['QC', 'JD', 'AD', '10D', 'KD', '9D'], 2: ['QS', 'QH', 'QD', 'JC', 'JS', 'JH'], 3: ['7C', '8C', '9C', '7S', '8S', '9S'], 4: ['AC', '10C', 'KC', 'AS', '10S', 'KS'], 5: ['AH', '10H', 'KH', '9H', '8H', '7H'] },
    blind: ['8D', '7D'], picker: null, partner: null, calledCard: null, pickerBuried: null,
    tricks: noPickDigest.tricks, scores: noPickDigest.scores,
  }
  const { container } = await show(digest)
  expect(screen.getByText('Sam had no face, no ace, no trump, no points. The hand was dealt again.')).toBeInTheDocument()
  expect(tilesIn(screen.getByRole('group', { name: 'Sam' }))).toEqual(['9S', '8S', '7S', '9C', '8C', '7C'].map(id => id.replace('S', '♠').replace('C', '♣')))
  for (const p of digest.players) expect(tilesIn(screen.getByRole('group', { name: p.username }))).toHaveLength(6)
  expect(tilesIn(screen.getByRole('group', { name: 'Blind' }))).toEqual(['8♦', '7♦'])
  expect(container.querySelector('.recap-tricks')).toBeNull()
  expect(screen.queryByText('Final')).toBeNull()
})

describe('a normal hand', () => {
  test('has the result, the picker, the call, the partner, the blind, and the buried cards', async () => {
    const digest = finished()
    await show(digest)
    expect(screen.getByRole('heading', { name: / won with \d+ points$/ })).toBeInTheDocument()
    const facts = screen.getByTestId('recap-facts')
    expect(facts).toHaveTextContent('Picker')
    expect(facts).toHaveTextContent('Andy')
    expect(tilesIn(facts)).toHaveLength(1)
    expect(facts).toHaveTextContent('Partner')
    expect(tilesIn(screen.getByRole('group', { name: 'Blind (picked up)' }))).toHaveLength(2)
    expect(tilesIn(screen.getByRole('group', { name: 'Picker buried' }))).toHaveLength(2)
  })

  test('on a phone each trick is a row of five tiles in play order with the winner marked', async () => {
    const digest = finished()
    await show(digest)
    const rows = [...document.querySelectorAll('.recap-tricks > li')]
    expect(rows).toHaveLength(6)
    rows.forEach((row, i) => {
      expect([...row.querySelectorAll('button')]).toHaveLength(5)
      const winner = row.querySelector('.is-winning')
      expect(winner.closest('button')).toHaveTextContent(digest.players.find(p => p.userId === digest.tricks[i].winnerUserId).username)
    })
    expect(within(rows[0]).getAllByRole('button')[0]).toHaveTextContent(digest.players.find(p => p.userId === digest.tricks[0].leaderUserId).username)
  })

  test('an under card is shown and labelled, and opens the replay at that play', async () => {
    const game = new FakeGame({ deal: UNDER_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace_under', 1, { suit: 'C', underCardId: '9D' })
    const digest = game.stepUntil(g => g.lastHand === 1).digest(1)
    await show(digest)
    for (const row of document.querySelectorAll('.recap-tricks > li')) expect(row.querySelectorAll('button')).toHaveLength(5)
    const under = [...document.querySelectorAll('.recap-play')].filter(b => b.textContent.includes('Under'))
    expect(under).toHaveLength(1)
    expect(plain(under[0].textContent)).toBe('9♦UnderAndy')
    const { seq } = digest.tricks.flatMap(t => t.plays).find(p => p.under)
    fireEvent.click(under[0])
    expect(nav).toHaveBeenLastCalledWith(`/recap/7/1/replay?seq=${seq}`)
  })

  test('a card opens the replay at that play', async () => {
    const digest = finished()
    await show(digest)
    fireEvent.click(document.querySelector('.recap-tricks button'))
    expect(nav).toHaveBeenCalledWith(`/recap/7/1/replay?seq=${digest.tricks[0].plays[0].seq}`)
  })
})

test('a leaster names the winner the server decided', async () => {
  const digest = finished({ settings: { no_pick_variant: 'leasters' } }, 99)
  // A lower score must not fool the page into naming someone else.
  digest.scores.forEach(s => { s.cardPoints = 1 })
  await show(digest)
  const winner = digest.players.find(p => p.userId === digest.result.winnerIds[0]).username
  expect(screen.getByRole('heading', { name: `${winner} won the Leaster with ${digest.result.points} points` })).toBeInTheDocument()
})

test("a schwanzer lists everyone's points, highest first, and no tricks", async () => {
  const { container } = await show(finished({ settings: { no_pick_variant: 'schwanzers' } }, 99))
  const points = screen.getAllByTestId(/^schwanzer-/).map(el => Number(el.textContent.match(/(\d+)$/)[1]))
  expect(points).toEqual([...points].sort((a, b) => b - a))
  expect(points).toHaveLength(5)
  expect(container.querySelector('.recap-tricks')).toBeNull()
})

test('a schwanzer shows every dealt hand and the blind, which nobody picked up', async () => {
  const digest = finished({ settings: { no_pick_variant: 'schwanzers' } }, 99)
  await show(digest)
  for (const p of digest.players) expect(tilesIn(screen.getByRole('group', { name: p.username }))).toHaveLength(6)
  expect(tilesIn(screen.getByRole('group', { name: 'Blind' }))).toHaveLength(2)
  expect(screen.queryByRole('group', { name: 'Blind (picked up)' })).toBeNull()
})

test('says when a recap does not exist or cannot be loaded', async () => {
  api.recap.getDigest.mockRejectedValueOnce(Object.assign(new Error('Not found.'), { status: 404 }))
  const { unmount } = render(<RecapPage gameId="7" handNumber="9" onNavigate={nav} />)
  expect(await screen.findByText('Recap not available.')).toBeInTheDocument()
  unmount()
  api.recap.getDigest.mockRejectedValueOnce(new Error('down'))
  render(<RecapPage gameId="7" handNumber="9" onNavigate={nav} />)
  expect(await screen.findByText('Failed to load recap.')).toBeInTheDocument()
})
