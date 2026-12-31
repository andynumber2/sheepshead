import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { OPTIONS, DEFAULT_SETTINGS, changedFromDefaults, optionValueLabel } from './optionInfo.js'
import OptionList from './OptionList.jsx'

describe('option facts', () => {
  test('two basics and four house rules, each described and tied to a rule', () => {
    expect(OPTIONS.filter(o => o.group === 'basics').map(o => o.key)).toEqual(['no_pick_variant', 'reveal_partner'])
    expect(OPTIONS.filter(o => o.group === 'house').map(o => o.key)).toEqual(['double_on_bump', 'johnny_blitz', 'misdeal', 'brent_rule'])
    for (const o of OPTIONS) {
      expect(o.name).toBeTruthy()
      expect(o.ruleId).toBeTruthy()
      expect(o.describe(o.defaultValue)).toMatch(/\.$/)
    }
  })

  test('the defaults for a new game have not changed', () => {
    expect(DEFAULT_SETTINGS).toEqual({ no_pick_variant: 'doublers', reveal_partner: false, double_on_bump: true, johnny_blitz: false, misdeal: true, brent_rule: true })
  })

  test('changedFromDefaults lists only what differs, and reads missing keys as the server does', () => {
    expect(changedFromDefaults(DEFAULT_SETTINGS)).toEqual([])
    const changed = changedFromDefaults({ ...DEFAULT_SETTINGS, no_pick_variant: 'leasters', johnny_blitz: true, brent_rule: false })
    expect(changed.map(o => o.key)).toEqual(['no_pick_variant', 'johnny_blitz', 'brent_rule'])
    expect(changedFromDefaults({ no_pick_variant: 'doublers' }).map(o => o.key)).toEqual(['double_on_bump'])
  })

  test('values are shown in words', () => {
    expect(OPTIONS.map(o => optionValueLabel(o, DEFAULT_SETTINGS))).toEqual(['Doublers', 'No', 'On', 'Off', 'On', 'On'])
  })
})

describe('OptionList', () => {
  const row = name => screen.getByRole('button', { name: new RegExp(`^${name}`) })

  test('nothing is sent until Done, which sends only what changed', async () => {
    const onSave = vi.fn().mockResolvedValue()
    render(<OptionList settings={DEFAULT_SETTINGS} canEdit onSave={onSave} />)
    expect(screen.getByText('Changes take effect next hand')).toBeInTheDocument()
    fireEvent.click(row('Brent rule'))
    fireEvent.click(row('When everyone passes'))
    expect(row('Brent rule')).toHaveTextContent('Off')
    expect(row('When everyone passes')).toHaveTextContent('Leasters')
    expect(onSave).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Done' })) })
    expect(onSave).toHaveBeenCalledWith({ no_pick_variant: 'leasters', brent_rule: false })
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull()
  })

  test('Cancel puts the values back', () => {
    render(<OptionList settings={DEFAULT_SETTINGS} canEdit onSave={vi.fn()} />)
    fireEvent.click(row('Misdeal'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(row('Misdeal')).toHaveTextContent('On')
  })

  test('changing an option back leaves nothing to save', () => {
    render(<OptionList settings={DEFAULT_SETTINGS} canEdit onSave={vi.fn()} />)
    fireEvent.click(row('Misdeal'))
    fireEvent.click(row('Misdeal'))
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull()
  })

  test('a failed save keeps the changes and says why', async () => {
    render(<OptionList settings={DEFAULT_SETTINGS} canEdit onSave={vi.fn().mockRejectedValue(new Error('Only the game admin can change settings.'))} />)
    fireEvent.click(row('Misdeal'))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Done' })) })
    expect(screen.getByRole('alert')).toHaveTextContent('Only the game admin can change settings.')
    expect(row('Misdeal')).toHaveTextContent('Off')
  })

  test('the defaults can be put back, and are sent like any other change', async () => {
    const onSave = vi.fn().mockResolvedValue()
    render(<OptionList settings={{ ...DEFAULT_SETTINGS, johnny_blitz: true }} canEdit onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(row('Johnny Blitz')).toHaveTextContent('Off')
    expect(onSave).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Done' })) })
    expect(onSave).toHaveBeenCalledWith({ johnny_blitz: false })
  })

  test('other players see the values and no buttons', () => {
    render(<OptionList settings={DEFAULT_SETTINGS} canEdit={false} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Johnny Blitz').closest('li')).toHaveTextContent('Off')
    expect(screen.getByText('Only the game admin can change these')).toBeInTheDocument()
  })
})
