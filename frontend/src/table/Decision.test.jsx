import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import Decision from './Decision.jsx'
import { FakeGame, PICK_DEAL, UNDER_DEAL, TEN_DEAL, KING_DEAL } from '../game/testGames.js'

const act = vi.fn()
const setUnderSuit = vi.fn()
beforeEach(() => { act.mockReset().mockResolvedValue(); setUnderSuit.mockReset() })

function show(game, props = {}, userId = '1') {
  return render(<Decision state={game.response(userId).state} userId={userId} lifted={[]} underSuit={null} setUnderSuit={setUnderSuit} onAct={act} {...props} />)
}
const click = name => fireEvent.click(screen.getByRole('button', { name }))
// What a player sees on each button, without the text meant for screen readers.
const buttons = () => screen.getAllByRole('button').map(b => (b.querySelector('[aria-hidden]') ?? b).textContent.replace(/\uFE0E/g, ''))
const buried = (deal, cardIds) => new FakeGame({ deal }).act('pick', 1).act('bury', 1, { cardIds })

describe('pick or pass', () => {
  test('two buttons, and any blitz the player holds', () => {
    show(new FakeGame({ deal: PICK_DEAL }))
    expect(buttons()).toEqual(['Pass', 'Pick'])
    click('Pick')
    expect(act).toHaveBeenCalledWith('pick')
    click('Pass')
    expect(act).toHaveBeenCalledWith('pass')
  })

  test('every blitz is its own button', () => {
    const deal = { blind: '10S 7C', hands: ['QC QS JC JS JH 9H', 'QD 7D AC 9C KH 8S', 'QH JD 10D 9D KC 8H', 'KS 8D AH 10C 9S 7H', 'AD KD AS 10H 8C 7S'] }
    show(new FakeGame({ deal, settings: { johnny_blitz: true } }))
    expect(buttons()).toEqual(['Black Blitz?', 'Johnny Blitz?', 'Pass', 'Pick'])
    click('Johnny Blitz?')
    expect(act).toHaveBeenCalledWith('blitz', { type: 'johnny' })
  })

  test('adds no text: the status line asks the question', () => {
    const { container } = show(new FakeGame({ deal: PICK_DEAL, multiplier: 2 }))
    expect(container.querySelector('p')).toBeNull()
  })
})

describe('bury', () => {
  const game = () => new FakeGame({ deal: PICK_DEAL }).act('pick', 1)

  test('counts the chosen cards and their points, and names both on the button', () => {
    const { rerender } = show(game(), { lifted: ['10S'] })
    expect(screen.getByText('1 of 2 chosen, 10 points')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bury' })).toBeDisabled()
    rerender(<Decision state={game().response('1').state} userId="1" lifted={['10S', 'KS']} underSuit={null} setUnderSuit={setUnderSuit} onAct={act} />)
    expect(screen.getByText('2 of 2 chosen, 14 points')).toBeInTheDocument()
    click(/^Bury 10♠.? and K♠.?$/)
    expect(act).toHaveBeenCalledWith('bury', { cardIds: ['10S', 'KS'] })
  })
})

describe('call', () => {
  test('ace: a tile for each callable card, with Alone beside them', () => {
    show(buried(PICK_DEAL, ['10S', 'KS']))
    expect(screen.getByText('The holder of the called ace is your partner')).toBeInTheDocument()
    expect(buttons()).toEqual(['A♣', 'A♥', 'Alone'])
    click('Call Ace of hearts')
    expect(act).toHaveBeenCalledWith('call_ace', { suit: 'H' })
  })

  test('ten and king use the same tiles and explain what will be forced', () => {
    const { unmount } = show(buried(TEN_DEAL, ['KS', '9H']))
    expect(screen.getByText(/You hold all three fail aces/)).toBeInTheDocument()
    click('Call 10 of spades')
    expect(act).toHaveBeenCalledWith('call_ten', { suit: 'S' })
    unmount()
    show(buried(KING_DEAL, ['QH', '7C']))
    expect(screen.getByText(/You hold all fail aces and tens/)).toBeInTheDocument()
    click('Call King of clubs')
    expect(act).toHaveBeenCalledWith('call_king', { suit: 'C' })
  })

  test('alone asks once more, with a way back', () => {
    show(buried(PICK_DEAL, ['10S', 'KS']))
    click('Alone')
    expect(act).not.toHaveBeenCalled()
    expect(screen.getByText('Play alone against all four?')).toBeInTheDocument()
    click('Back')
    expect(buttons()).toContain('Alone')
    click('Alone')
    click('Alone')
    expect(act).toHaveBeenCalledWith('go_alone')
  })

  test('under: each ace reads Under, then a card is chosen and confirmed, with a way back', () => {
    const game = buried(UNDER_DEAL, ['10S', 'KS'])
    const { rerender } = show(game)
    expect(screen.getByText('You hold no fail card of any callable suit. Place an under card and call Under:')).toBeInTheDocument()
    expect(buttons()).toEqual(['A♣Under', 'A♠Under', 'A♥Under', 'Alone'])
    click('Call Ace of clubs Under')
    expect(setUnderSuit).toHaveBeenCalledWith('C')
    const step = lifted => <Decision state={game.response('1').state} userId="1" lifted={lifted} underSuit="C" setUnderSuit={setUnderSuit} onAct={act} />
    rerender(step([]))
    expect(screen.getByText(/It has no power; it must be played when the called suit is led\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
    click('Back')
    expect(setUnderSuit).toHaveBeenCalledWith(null)
    rerender(step(['QH']))
    click('Confirm')
    expect(act).toHaveBeenCalledWith('call_ace_under', { suit: 'C', underCardId: 'QH' })
  })
})

describe('crack and recrack', () => {
  test('a picker who leads the first trick is offered the recrack', () => {
    const game = buried(PICK_DEAL, ['10S', 'KS']).act('call_ace', 1, { suit: 'C' }).act('crack', 2)
    show(game)
    expect(screen.getByRole('button', { name: 'Recrack (×4)' })).toHaveClass('button-primary')
    click('Recrack (×4)')
    expect(act).toHaveBeenCalledWith('recrack')
  })

  test('the time left shows under the button, when there is a limit', () => {
    const textOf = (game, props) => {
      const { container, unmount } = show(game, props)
      const text = container.textContent
      unmount()
      return text
    }
    const cracked = buried(PICK_DEAL, ['10S', 'KS']).act('call_ace', 1, { suit: 'C' }).act('crack', 2)
    expect(textOf(cracked, { secondsLeft: 8 })).toBe('Recrack (×4)8 seconds left')
    const emmaPicked = new FakeGame({ deal: PICK_DEAL, dealerSeat: 0 }).act('pick', 2).act('bury', 2, { cardIds: ['KC', '8H'] }).act('call_ace', 2, { suit: 'C' })
    expect(textOf(emmaPicked, { secondsLeft: 1 })).toBe('Crack (×2)1 second left')
    expect(textOf(emmaPicked)).toBe('Crack (×2)')
  })

  test('nothing to decide shows nothing', () => {
    const { container } = show(buried(PICK_DEAL, ['10S', 'KS']).act('call_ace', 1, { suit: 'C' }))
    expect(container).toBeEmptyDOMElement()
  })
})

test('the suggested button is marked in words', () => {
  show(new FakeGame({ deal: PICK_DEAL }), { suggestion: 'pick' })
  expect(screen.getByRole('button', { name: /Pick/ })).toHaveTextContent('Suggested')
})

test('nothing can be pressed while an action is being sent', () => {
  show(new FakeGame({ deal: PICK_DEAL }), { busy: true })
  for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
})
