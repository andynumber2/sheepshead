import { describe, it, expect } from 'vitest'
import { readSettings, BOOLEAN_SETTINGS } from './gameSettings.js'

describe('readSettings', () => {
  it('gives the read defaults for empty settings', () => {
    expect(readSettings({})).toEqual({
      is_test_mode: false,
      reveal_partner: false,
      double_on_bump: false,
      johnny_blitz: false,
      misdeal: true,
      brent_rule: true,
    })
    expect(readSettings({})).toEqual(BOOLEAN_SETTINGS)
  })

  it('reads a stored 0 or false as off', () => {
    const settings = readSettings({ misdeal: 0, brent_rule: false })
    expect(settings.misdeal).toBe(false)
    expect(settings.brent_rule).toBe(false)
  })

  it('reads a stored 1 as on', () => {
    expect(readSettings({ johnny_blitz: 1 }).johnny_blitz).toBe(true)
  })

  it('reads null as the default', () => {
    expect(readSettings({ misdeal: null, reveal_partner: null })).toMatchObject({ misdeal: true, reveal_partner: false })
  })

  it('passes non-boolean keys through', () => {
    const settings = readSettings({ no_pick_variant: 'leasters', doubler_multiplier: 4 })
    expect(settings.no_pick_variant).toBe('leasters')
    expect(settings.doubler_multiplier).toBe(4)
  })

  it('does not mutate its input', () => {
    const raw = { misdeal: 0, johnny_blitz: 1 }
    readSettings(raw)
    expect(raw).toEqual({ misdeal: 0, johnny_blitz: 1 })
  })
})
