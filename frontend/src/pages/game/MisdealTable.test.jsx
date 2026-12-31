import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import MisdealTable from './MisdealTable.jsx'
import { cardName } from '../../lib/cards.js'

const c = (rank, suit) => ({ id: `${rank}${suit}`, rank, suit })

const players = [
  { user_id: 3, username: 'Sam',   seat: 2 },
  { user_id: 1, username: 'Ann',   seat: 0 },
  { user_id: 2, username: 'Bob',   seat: 1 },
  { user_id: 5, username: 'Eve',   seat: 4 },
  { user_id: 4, username: 'Dan',   seat: 3 },
]

const hands = {
  1: [c('Q', 'C'), c('J', 'D'), c('A', 'S'), c('K', 'S'), c('10', 'H'), c('A', 'H')],
  2: [c('Q', 'S'), c('J', 'C'), c('A', 'C'), c('K', 'C'), c('10', 'C'), c('K', 'H')],
  3: [c('7', 'C'), c('8', 'C'), c('9', 'S'), c('7', 'H'), c('8', 'H'), c('9', 'H')],
  4: [c('Q', 'H'), c('J', 'S'), c('7', 'D'), c('8', 'D'), c('9', 'D'), c('A', 'D')],
  5: [c('Q', 'D'), c('J', 'H'), c('K', 'D'), c('10', 'S'), c('8', 'S'), c('9', 'C')],
}

const misdealState = (patch = {}) => ({
  phase: 'misdeal',
  handNumber: 1,
  hands,
  blind: [c('10', 'D'), c('7', 'S')],
  misdeal: { userId: '3', secondsLeft: 10 },
  ...patch,
})

const renderPanel = (props = {}) => render(
  <MisdealTable viewerId="1" state={misdealState()} players={players} canRedeal onRedeal={() => {}} busy={false} {...props} />,
)

describe('MisdealTable', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  test('shows all 32 cards face up', () => {
    renderPanel()
    const ids = [...Object.values(hands).flat(), c('10', 'D'), c('7', 'S')].map(card => card.id)
    expect(ids).toHaveLength(32)
    for (const id of ids) expect(screen.getByRole('img', { name: cardName(id) })).toBeTruthy()
    expect(screen.queryByLabelText('Hidden card')).toBeNull()
  })

  test('the heading and the highlighted row name the misdealt player', () => {
    renderPanel()
    expect(screen.getByRole('heading', { name: 'Misdeal: Sam has no face, no ace, no trump, no points' })).toBeTruthy()
    const marked = screen.getByText('Misdealt').closest('.misdeal-row')
    expect(marked.classList.contains('is-misdealt')).toBe(true)
    expect(marked.textContent).toContain('Sam')
    expect(document.querySelectorAll('.misdeal-row.is-misdealt')).toHaveLength(1)
  })

  test('rows are in seat order, the viewer first, then the blind', () => {
    renderPanel({ viewerId: '3' })
    const names = [...document.querySelectorAll('.misdeal-row')].map(el => el.getAttribute('aria-label'))
    expect(names).toEqual(['Sam', 'Dan', 'Eve', 'Ann', 'Bob', 'Blind'])
  })

  test('counts down with no button, then shows the button at zero', async () => {
    renderPanel()
    expect(screen.getByText('You can deal again in 10 seconds')).toBeTruthy()
    expect(screen.queryByText('Deal again')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(9000))
    expect(screen.getByText('You can deal again in 1 second')).toBeTruthy()
    expect(screen.queryByText('Deal again')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(screen.queryByText(/You can deal again in/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Deal again' })).toBeTruthy()
  })

  test('the button calls onRedeal and is disabled while busy', async () => {
    const onRedeal = vi.fn()
    const { rerender } = renderPanel({ onRedeal, state: misdealState({ misdeal: { userId: '3', secondsLeft: 0 } }) })
    fireEvent.click(screen.getByRole('button', { name: 'Deal again' }))
    expect(onRedeal).toHaveBeenCalledTimes(1)
    rerender(<MisdealTable viewerId="1" state={misdealState({ misdeal: { userId: '3', secondsLeft: 0 } })} players={players} canRedeal onRedeal={onRedeal} busy />)
    expect(screen.getByRole('button', { name: 'Deal again' }).disabled).toBe(true)
  })

  test('a later poll for the same hand does not restart the countdown', async () => {
    const { rerender } = renderPanel()
    await act(() => vi.advanceTimersByTimeAsync(3000))
    rerender(<MisdealTable viewerId="1" state={misdealState({ misdeal: { userId: '3', secondsLeft: 9 } })} players={players} canRedeal onRedeal={() => {}} busy={false} />)
    expect(screen.getByText('You can deal again in 7 seconds')).toBeTruthy()
    await act(() => vi.advanceTimersByTimeAsync(7000))
    expect(screen.getByRole('button', { name: 'Deal again' })).toBeTruthy()
  })

  test('a new hand number restarts the countdown', async () => {
    const { rerender } = renderPanel()
    await act(() => vi.advanceTimersByTimeAsync(10000))
    expect(screen.getByRole('button', { name: 'Deal again' })).toBeTruthy()
    rerender(<MisdealTable viewerId="1" state={misdealState({ handNumber: 2 })} players={players} canRedeal onRedeal={() => {}} busy={false} />)
    expect(screen.getByText('You can deal again in 10 seconds')).toBeTruthy()
    expect(screen.queryByText('Deal again')).toBeNull()
  })

  test('mounting with no time left shows the button at once', () => {
    renderPanel({ state: misdealState({ misdeal: { userId: '3', secondsLeft: 0 } }) })
    expect(screen.getByRole('button', { name: 'Deal again' })).toBeTruthy()
  })

  test('a late tick after a long sleep shows the button', async () => {
    renderPanel()
    // The tab sleeps: the clock jumps a minute but no timer has fired yet.
    vi.setSystemTime(Date.now() + 60000)
    await act(() => vi.advanceTimersByTimeAsync(250))
    expect(screen.getByRole('button', { name: 'Deal again' })).toBeTruthy()
  })

  test('without canRedeal there is never a button', async () => {
    renderPanel({ canRedeal: false })
    await act(() => vi.advanceTimersByTimeAsync(20000))
    expect(screen.queryByText('Deal again')).toBeNull()
    expect(screen.getByText('Waiting for a player to deal again')).toBeTruthy()
  })
})
