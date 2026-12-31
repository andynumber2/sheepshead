import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

vi.mock('../../lib/api.js', () => ({ api: { recap: { listHands: vi.fn() } } }))

import HandHistory, { thisHandLines } from './HandHistory.jsx'
import { api } from '../../lib/api.js'

const players = [{ user_id: 1, username: 'Andy' }, { user_id: 2, username: 'KD' }]
const plain = lines => lines.map(l => l.replace(/\uFE0E/g, ''))

describe('this hand', () => {
  test('starts after the last finished hand and leaves out every card play', () => {
    const log = ['{{player:2}} passed.', '--- Hand 1 complete ---', '{{player:1}} picked.', '{{player:1}} called AC and placed a card under.', '{{player:1}} played the under card.', '{{player:2}} played 10H.', '{{player:2}} won the trick.', '{{player:2}} cracked! Hand stakes ×2.']
    expect(plain(thisHandLines({ log }, players))).toEqual(['Andy picked.', 'Andy called A♣ and placed a card under.', 'KD cracked! Hand stakes ×2.'])
  })
})

describe('finished hands', () => {
  const hand = n => ({ handNumber: n, variant: 'misdeal', players: [], result: null })
  const show = () => render(<HandHistory gameId={7} state={null} players={players} viewerId="1" onOpenHand={() => {}} />)

  test('older hands load on request', async () => {
    api.recap.listHands.mockResolvedValueOnce({ hands: [hand(3)], more: true }).mockResolvedValueOnce({ hands: [hand(2)], more: false })
    show()
    await act(async () => {})
    await act(async () => { fireEvent.click(screen.getByText('Show earlier hands')) })
    expect(api.recap.listHands).toHaveBeenLastCalledWith(7, 3)
    expect(screen.getAllByText(/^Hand \d: misdeal$/).map(b => b.textContent)).toEqual(['Hand 3: misdeal', 'Hand 2: misdeal'])
    expect(screen.queryByText('Show earlier hands')).toBeNull()
  })

  test('two quick presses load the older hands once', async () => {
    let answer
    api.recap.listHands.mockReset().mockResolvedValueOnce({ hands: [hand(3)], more: true }).mockReturnValue(new Promise(resolve => { answer = resolve }))
    show()
    await act(async () => {})
    fireEvent.click(screen.getByText('Show earlier hands'))
    fireEvent.click(screen.getByText('Show earlier hands'))
    await act(async () => answer({ hands: [hand(2)], more: false }))
    expect(api.recap.listHands).toHaveBeenCalledTimes(2)
    expect(screen.getAllByText('Hand 2: misdeal')).toHaveLength(1)
  })

  test('a failed load says so and can be tried again', async () => {
    api.recap.listHands.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({ hands: [], more: false })
    show()
    await act(async () => {})
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load hand history')
    await act(async () => { fireEvent.click(screen.getByText('Try again')) })
    expect(screen.getByText('No finished hands yet')).toBeInTheDocument()
  })
})
