import { describe, test, expect, vi } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import Table from './Table.jsx'
import Hand from './Hand.jsx'
import TopBar from './TopBar.jsx'
import LastTrick, { LastTrickButton } from './LastTrick.jsx'
import { buildSeats } from '../game/tableModel.js'
import { FakeGame, PICK_DEAL } from '../game/testGames.js'

function seatsFor(game, viewerId = '1') {
  const g = game.response(viewerId)
  return buildSeats({ players: g.players, state: g.state, viewerId, adminUserId: 1, trick: g.state.currentTrick, turnUserId: '1' })
}

describe('Table', () => {
  test('draws five named seats with today and lifetime scores and their marks', () => {
    render(<Table seats={seatsFor(new FakeGame({ deal: PICK_DEAL }))} />)
    const seats = screen.getAllByRole('group')
    expect(seats.map(s => s.getAttribute('aria-label'))).toEqual(['Andy', 'Emma', 'Oliver', 'Sam', 'Kim'])
    expect(seats[0]).toHaveTextContent('Today +7')
    expect(seats[0]).toHaveTextContent('Lifetime +42')
    expect(within(seats[4]).getByText('Dealer')).toBeInTheDocument()
    expect(seats[0]).toHaveTextContent('Admin')
  })

  test('an open seat says so and has no score', () => {
    const seats = seatsFor(new FakeGame())
    seats[2] = { ...seats[2], open: true, name: null, marks: [] }
    render(<Table seats={seats} />)
    const open = screen.getByRole('group', { name: 'Empty seat' })
    expect(open).not.toHaveTextContent('Today')
  })

  test('shows whatever is put at a seat, in the middle, and over the table', () => {
    render(<Table seats={seatsFor(new FakeGame())} extras={{ 3: <button>Replace</button> }} prompt={<p>Pick the blind?</p>} cover={<p>Result</p>} />)
    expect(within(screen.getByRole('group', { name: 'Oliver' })).getByText('Replace')).toBeInTheDocument()
    expect(screen.getByText('Pick the blind?')).toBeInTheDocument()
    expect(screen.getByText('Result')).toBeInTheDocument()
  })
})

describe('Hand', () => {
  test('keeps the gap of a played card and dims what cannot be played', () => {
    const onTap = vi.fn()
    const { container } = render(<Hand slots={['QC', null, 'AS']} legalIds={['QC']} lifted={['QC']} onTap={onTap} />)
    expect(container.querySelectorAll('.hand > *')).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'Ace of spades' }))
    expect(onTap).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Queen of clubs' }))
    expect(onTap).toHaveBeenCalledWith('QC')
  })

  test('cards are not dimmed when it is not the time to choose one', () => {
    render(<Hand slots={['QC', 'AS']} legalIds={null} onTap={() => {}} />)
    expect(screen.getByRole('img', { name: 'Queen of clubs' })).not.toHaveClass('is-dimmed')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('TopBar', () => {
  test('says what was called and which trick it is; the stakes button lists why', () => {
    const stakes = { total: 4, reasons: [{ kind: 'doubler', times: 2 }, { kind: 'crack', times: 2 }] }
    render(<TopBar called={{ card: 'A♣' }} phase="Trick 3 of 6" stakes={stakes} onMenu={() => {}} />)
    expect(screen.getByText('Called:')).toHaveTextContent('Called: A♣')
    expect(screen.getByText('Trick 3 of 6')).toBeInTheDocument()
    expect(screen.queryByText('Doubler ×2')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /×4/ }))
    expect(screen.getByText('Doubler ×2')).toBeInTheDocument()
    expect(screen.getByText('Crack ×2')).toBeInTheDocument()
  })

  test('keeps the space for the stakes when there are none', () => {
    const { container } = render(<TopBar called={null} phase="Picking" stakes={{ total: 1, reasons: [] }} onMenu={() => {}} />)
    expect(container.querySelector('.top-stakes')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /×/ })).toBeNull()
  })
})

describe('LastTrick', () => {
  const trick = { winnerId: '2', points: 26, cardId: 'QS', plays: [{ userId: '1', name: 'Andy', cardId: 'AD' }, { userId: '2', name: 'Emma', cardId: 'QS' }] }

  test('shows the cards in play order, who played each, and who won', () => {
    render(<LastTrick trick={trick} winnerName="Emma" />)
    expect(screen.getAllByRole('listitem').map(li => li.textContent.replace(/\uFE0E/g, ''))).toEqual(['Andy', 'Emma'])
    expect(screen.getByRole('img', { name: 'Queen of spades, winning' })).toBeInTheDocument()
    expect(screen.getByText(/Emma took 26 points with Q♠/)).toBeInTheDocument()
  })

  test('says so before any trick is played', () => {
    render(<LastTrick trick={null} />)
    expect(screen.getByText('No tricks played yet')).toBeInTheDocument()
  })

  test('the phone button names the winner and the points, and opens the trick', () => {
    const onOpen = vi.fn()
    render(<LastTrickButton trick={trick} winnerName="Emma" onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: 'Last: Emma, 26' }))
    expect(onOpen).toHaveBeenCalled()
  })
})
