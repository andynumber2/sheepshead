import { describe, test, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: { recap: { getDigest: vi.fn() } },
}))

import RecapPage from './RecapPage.jsx'
import { api } from '../lib/api.js'

const players = [
  { userId: '1', username: 'Andy', seat: 0, isBot: false },
  { userId: '2', username: 'Bot-Lou', seat: 1, isBot: true },
]

// Deliberately populated: the section components render only when given data,
// so empty fixtures would pass even if RecapPage rendered them for no_pick.
const noPickDigest = {
  gameId: 7, handNumber: 3, variant: 'no_pick', callMode: null,
  completedAt: null, players, dealt: {},
  blind: ['AC', '7D'],
  picker: { userId: '1' },
  partner: null, calledCard: null,
  pickerBuried: ['10H', 'KS'],
  tricks: [{
    trickNumber: 1, leaderUserId: '1', winnerUserId: '2', cardPoints: 11,
    plays: [{ userId: '1', card: 'AS', seq: 5 }, { userId: '2', card: 'QC', seq: 6 }],
  }],
  scores: [{ userId: '1', cardPoints: 0, scoreDelta: 0 }],
}

describe('RecapPage no_pick hand', () => {
  test('shows the doubler message and hides every normal-hand section', async () => {
    api.recap.getDigest.mockResolvedValue(noPickDigest)
    const { container } = render(<RecapPage gameId={7} handNumber={3} onNavigate={() => {}} />)
    expect(await screen.findByText('Everyone passed. Stakes doubled for the next hand.')).toBeTruthy()
    expect(screen.getByText('No pick')).toBeTruthy()
    expect(screen.queryByText('Blind (picked up)')).toBeNull()
    expect(screen.queryByText('Picker buried')).toBeNull()
    expect(container.querySelector('.recap-trick-table')).toBeNull()
    expect(screen.queryByText(/Green outline/)).toBeNull()
    expect(screen.queryByText('Final')).toBeNull()
  })
})

const fivePlayers = [
  { userId: '1', username: 'Andy', seat: 0, isBot: false },
  { userId: '2', username: 'Bot-Lou', seat: 1, isBot: true },
  { userId: '3', username: 'Sam', seat: 2, isBot: false },
  { userId: '4', username: 'Bot-Tom', seat: 3, isBot: true },
  { userId: '5', username: 'Bot-Pat', seat: 4, isBot: true },
]

// Tricks and scores are populated so the test fails if RecapPage drew them.
const misdealDigest = {
  gameId: 7, handNumber: 2, variant: 'misdeal', callMode: null,
  completedAt: null, players: fivePlayers,
  misdeal: { userId: '3' },
  dealt: {
    1: ['QC', 'JD', 'AD', '10D', 'KD', '9D'],
    2: ['QS', 'QH', 'QD', 'JC', 'JS', 'JH'],
    3: ['7C', '8C', '9C', '7S', '8S', '9S'],
    4: ['AC', '10C', 'KC', 'AS', '10S', 'KS'],
    5: ['AH', '10H', 'KH', '9H', '8H', '7H'],
  },
  blind: ['8D', '7D'],
  picker: null, partner: null, calledCard: null, pickerBuried: null,
  tricks: [{
    trickNumber: 1, leaderUserId: '1', winnerUserId: '2', cardPoints: 11,
    plays: [{ userId: '1', card: 'AS', seq: 5 }, { userId: '2', card: 'QC', seq: 6 }],
  }],
  scores: [{ userId: '1', cardPoints: 0, scoreDelta: 0 }],
}

describe('RecapPage misdeal hand', () => {
  test('shows who misdealt, every dealt hand, and the blind, and nothing about play', async () => {
    api.recap.getDigest.mockResolvedValue(misdealDigest)
    const { container } = render(<RecapPage gameId={7} handNumber={2} onNavigate={() => {}} />)
    expect(await screen.findByText('Sam had no face, no ace, no trump, no points. The hand was dealt again.')).toBeTruthy()
    expect(screen.getByText('Misdeal')).toBeTruthy()
    for (const p of fivePlayers) {
      const label = screen.getByText(p.username)
      const cards = [...label.closest('.group').querySelectorAll('.recap-card-static')].map(c => c.textContent)
      expect(cards).toEqual(misdealDigest.dealt[p.userId])
      expect(label.closest('.recap-misdeal-hand')).toBeTruthy()
      expect(label.closest('.recap-blind')).toBeNull()
    }
    expect(container.querySelector('.recap-no-pick')).toBeNull()
    const blindCards = [...screen.getByText('Blind').closest('.group').querySelectorAll('.recap-card-static')]
      .map(c => c.textContent)
    expect(blindCards).toEqual(['8D', '7D'])
    expect(screen.queryByText('Blind (picked up)')).toBeNull()
    expect(container.querySelector('.recap-trick-table')).toBeNull()
    expect(screen.queryByText(/Green outline/)).toBeNull()
    expect(screen.queryByText('Final')).toBeNull()
  })
})
