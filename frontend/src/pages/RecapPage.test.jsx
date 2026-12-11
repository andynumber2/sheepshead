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
