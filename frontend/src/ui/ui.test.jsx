import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import Button from './Button.jsx'
import Sheet from './Sheet.jsx'
import Confirm from './Confirm.jsx'
import CardFace from './CardFace.jsx'
import CardTile from './CardTile.jsx'
import NamePlate from './NamePlate.jsx'
import StatusLine from './StatusLine.jsx'
import Field from './Field.jsx'

test('a button does not submit a form unless told to, and says when it is busy', () => {
  render(<Button busy>Save</Button>)
  const button = screen.getByRole('button', { name: 'Save' })
  expect(button).toHaveAttribute('type', 'button')
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('aria-busy', 'true')
})

describe('Sheet', () => {
  function Host() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        {open && <Sheet title="Menu" closeLabel="Back to the table" onClose={() => setOpen(false)}><button>One</button><button>Two</button></Sheet>}
      </>
    )
  }
  function openSheet() {
    render(<Host />)
    const opener = screen.getByText('Open')
    opener.focus()
    fireEvent.click(opener)
    return opener
  }

  test('is a labelled dialog that takes focus, and gives it back on Escape', () => {
    const opener = openSheet()
    const dialog = screen.getByRole('dialog', { name: 'Menu' })
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  test('Tab stays inside it', () => {
    openSheet()
    const close = screen.getByRole('button', { name: 'Back to the table' })
    close.focus()
    fireEvent.keyDown(close, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByText('One'))
    fireEvent.keyDown(document.activeElement, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(close)
  })

  test('a click on the shade closes it, a click inside does not', () => {
    openSheet()
    fireEvent.click(screen.getByText('One'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('shade'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

test('Confirm asks its question and names the action on the button', () => {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(<Confirm question="Leave this game?" action="Leave game" onConfirm={onConfirm} onCancel={onCancel} />)
  expect(screen.getByRole('alertdialog', { name: 'Leave this game?' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Leave game' }))
  expect(onConfirm).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onCancel).toHaveBeenCalledOnce()
})

describe('CardFace', () => {
  test('a playable card is a button with its spoken name', () => {
    const onTap = vi.fn()
    render(<CardFace id="QC" onTap={onTap} />)
    fireEvent.click(screen.getByRole('button', { name: 'Queen of clubs' }))
    expect(onTap).toHaveBeenCalledWith('QC')
  })

  test('a dimmed card is announced as unavailable and does nothing', () => {
    const onTap = vi.fn()
    render(<CardFace id="7H" onTap={onTap} dimmed />)
    const card = screen.getByRole('button', { name: '7 of hearts' })
    expect(card).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(card)
    expect(onTap).not.toHaveBeenCalled()
  })

  test('lifted, winning, tagged, and suggested can be told apart without color', () => {
    const { rerender } = render(<CardFace id="7H" onTap={() => {}} lifted />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
    rerender(<CardFace id="7H" winning />)
    expect(screen.getByRole('img', { name: '7 of hearts, winning' })).toHaveClass('is-winning')
    rerender(<CardFace id="7H" tag="Under" />)
    expect(screen.getByRole('img', { name: '7 of hearts, under' })).toHaveTextContent('Under')
    rerender(<CardFace id="7H" onTap={() => {}} suggested />)
    expect(screen.getByText('Suggested')).toBeInTheDocument()
  })
})

test('a tile shows a large rank and suit and is said as a card', () => {
  render(<CardTile id="10H" />)
  expect(screen.getByRole('img', { name: '10 of hearts' })).toHaveClass('is-red')
})

test("a bot's plate says so on hover and to screen readers", () => {
  const { rerender } = render(<NamePlate name="Oliver" bot turn />)
  const plate = screen.getByTitle('Bot player')
  expect(plate).toHaveClass('is-bot', 'is-turn')
  expect(plate).toHaveTextContent('Oliver, Bot player')
  rerender(<NamePlate name="Oliver" />)
  expect(screen.queryByTitle('Bot player')).toBeNull()
})

test('the status line is a live region that marks when the player must act', () => {
  const { rerender } = render(<StatusLine text="Emma's turn" />)
  expect(screen.getByRole('status')).not.toHaveClass('is-urgent')
  rerender(<StatusLine text="Your turn" urgent />)
  expect(screen.getByRole('status')).toHaveClass('is-urgent')
})

test('the status line can show one text and speak another', () => {
  const { container } = render(<StatusLine text="Kim leads in 8 seconds" spoken="Kim's turn" />)
  const shown = screen.getByText('Kim leads in 8 seconds')
  expect(shown).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText("Kim's turn")).toHaveClass('visually-hidden')
  // The screen tests measure this one box.
  expect(container.querySelectorAll('.status > span')).toHaveLength(1)
})

test('a field ties its error and hint to the input', () => {
  render(<Field label="Username" hint="Letters only." error="Username already taken." value="" onChange={() => {}} />)
  const input = screen.getByLabelText('Username')
  expect(input).toHaveAccessibleDescription('Username already taken. Letters only.')
  expect(input).toBeInvalid()
})
