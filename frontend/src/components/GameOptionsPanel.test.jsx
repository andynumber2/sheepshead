import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: { games: { updateSettings: vi.fn() } },
}))

import GameOptionsPanel from './GameOptionsPanel.jsx'
import { api } from '../lib/api.js'

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  api.games.updateSettings.mockReset().mockResolvedValue({ settings: {} })
})

const base = { no_pick_variant: 'doublers', reveal_partner: false, double_on_bump: true, johnny_blitz: false }
// What create mode reports for `base`: the two newer options default to on.
const sent = { ...base, misdeal: true, brent_rule: true }

const MISDEAL_LABEL = 'Misdeal: no face, no ace, no trump, no points'
const BRENT_LABEL = 'Brent rule'

describe('GameOptionsPanel: misdeal and brent_rule', () => {
  test('both are checked when values lack the keys', () => {
    render(<GameOptionsPanel mode="create" open values={base} onChange={() => {}} onClose={() => {}} />)
    expect(screen.getByLabelText(MISDEAL_LABEL).checked).toBe(true)
    expect(screen.getByLabelText(BRENT_LABEL).checked).toBe(true)
  })

  test('stored false shows unchecked', () => {
    render(<GameOptionsPanel mode="create" open values={{ ...base, misdeal: false, brent_rule: false }} onChange={() => {}} onClose={() => {}} />)
    expect(screen.getByLabelText(MISDEAL_LABEL).checked).toBe(false)
    expect(screen.getByLabelText(BRENT_LABEL).checked).toBe(false)
  })

  test('create mode sends all six fields', () => {
    const onChange = vi.fn()
    render(<GameOptionsPanel mode="create" open values={base} onChange={onChange} onClose={() => {}} />)
    fireEvent.click(screen.getByLabelText(MISDEAL_LABEL))
    expect(onChange).toHaveBeenLastCalledWith({ ...sent, misdeal: false })
    fireEvent.click(screen.getByLabelText(BRENT_LABEL))
    expect(onChange).toHaveBeenLastCalledWith({ ...sent, misdeal: false, brent_rule: false })
  })

  test('update mode sends only the changed fields', async () => {
    render(<GameOptionsPanel mode="update" gameId={7} open values={base} onUpdated={() => {}} onClose={() => {}} />)
    fireEvent.click(screen.getByLabelText(BRENT_LABEL))
    await act(async () => { fireEvent.click(screen.getByText('Done')) })
    expect(api.games.updateSettings).toHaveBeenCalledWith(7, { brent_rule: false, log_change: true })
  })

  test('update mode sends nothing when a box is toggled back', async () => {
    const onClose = vi.fn()
    render(<GameOptionsPanel mode="update" gameId={7} open values={base} onUpdated={() => {}} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText(MISDEAL_LABEL))
    fireEvent.click(screen.getByLabelText(MISDEAL_LABEL))
    await act(async () => { fireEvent.click(screen.getByText('Done')) })
    expect(api.games.updateSettings).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  test('read-only view lists both as On or Off', () => {
    render(<GameOptionsPanel mode="update" gameId={7} open role="player" values={{ ...base, misdeal: false }} onClose={() => {}} />)
    expect(screen.getByText(MISDEAL_LABEL).nextSibling.textContent).toBe('Off')
    expect(screen.getByText(BRENT_LABEL).nextSibling.textContent).toBe('On')
  })
})

describe('GameOptionsPanel: johnny_blitz', () => {
  test('create mode reports johnny_blitz', () => {
    const onChange = vi.fn()
    render(<GameOptionsPanel mode="create" open values={base} onChange={onChange} onClose={() => {}} />)
    const box = screen.getByLabelText('Johnny Blitzing')
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(onChange).toHaveBeenCalledWith({ ...sent, johnny_blitz: true })
  })

  test('create mode keeps johnny_blitz when another option changes', () => {
    const onChange = vi.fn()
    render(<GameOptionsPanel mode="create" open values={{ ...base, johnny_blitz: true }} onChange={onChange} onClose={() => {}} />)
    fireEvent.click(screen.getByLabelText('Leasters'))
    expect(onChange).toHaveBeenLastCalledWith({ ...sent, no_pick_variant: 'leasters', johnny_blitz: true })
    fireEvent.click(screen.getByLabelText('Shown'))
    expect(onChange).toHaveBeenLastCalledWith({ ...sent, no_pick_variant: 'leasters', reveal_partner: true, johnny_blitz: true })
    fireEvent.click(screen.getByLabelText('Double on the Bump?'))
    expect(onChange).toHaveBeenLastCalledWith({ ...sent, no_pick_variant: 'leasters', reveal_partner: true, double_on_bump: false, johnny_blitz: true })
  })

  test('update mode sends only the changed setting', async () => {
    render(<GameOptionsPanel mode="update" gameId={7} open values={base} onUpdated={() => {}} onClose={() => {}} />)
    fireEvent.click(screen.getByLabelText('Johnny Blitzing'))
    await act(async () => { fireEvent.click(screen.getByText('Done')) })
    expect(api.games.updateSettings).toHaveBeenCalledWith(7, { johnny_blitz: true, log_change: true })
  })

  test('read-only mode shows the setting', () => {
    render(<GameOptionsPanel mode="update" gameId={7} open role="player" values={{ ...base, double_on_bump: true, johnny_blitz: false }} onClose={() => {}} />)
    expect(screen.getByText('Johnny Blitzing')).toBeTruthy()
    expect(screen.getAllByText('Off')).toHaveLength(1)
  })
})
