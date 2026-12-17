import { describe, it, expect } from 'vitest'
import { formatSettingsSummary } from './settingsSummary.js'

describe('formatSettingsSummary', () => {
  it('renders leasters, partner shown, DOB on', () => {
    expect(formatSettingsSummary({
      no_pick_variant: 'leasters',
      reveal_partner: true,
      double_on_bump: true,
    })).toBe('Leasters · Partner: shown · DOB: on · Johnny Blitzing: off · Misdeal: on · Brent rule: on')
  })

  it('renders doublers, partner hidden, DOB off', () => {
    expect(formatSettingsSummary({
      no_pick_variant: 'doublers',
      reveal_partner: false,
      double_on_bump: false,
    })).toBe('Doublers · Partner: hidden · DOB: off · Johnny Blitzing: off · Misdeal: on · Brent rule: on')
  })

  it('renders schwanzers, partner shown, DOB off', () => {
    expect(formatSettingsSummary({
      no_pick_variant: 'schwanzers',
      reveal_partner: true,
      double_on_bump: false,
    })).toBe('Schwanzers · Partner: shown · DOB: off · Johnny Blitzing: off · Misdeal: on · Brent rule: on')
  })

  it('always shows DOB state (not conditional)', () => {
    const off = formatSettingsSummary({
      no_pick_variant: 'leasters',
      reveal_partner: true,
      double_on_bump: false,
    })
    expect(off).toContain('DOB: off')
  })

  it('renders Johnny Blitzing on', () => {
    expect(formatSettingsSummary({
      no_pick_variant: 'leasters',
      reveal_partner: true,
      double_on_bump: true,
      johnny_blitz: true,
    })).toBe('Leasters · Partner: shown · DOB: on · Johnny Blitzing: on · Misdeal: on · Brent rule: on')
  })

  it('renders a missing johnny_blitz key as off', () => {
    expect(formatSettingsSummary({
      no_pick_variant: 'leasters',
      reveal_partner: true,
      double_on_bump: true,
    })).toBe('Leasters · Partner: shown · DOB: on · Johnny Blitzing: off · Misdeal: on · Brent rule: on')
  })

  it('renders missing misdeal and brent_rule keys as on', () => {
    const summary = formatSettingsSummary({ no_pick_variant: 'leasters', reveal_partner: true, double_on_bump: true })
    expect(summary).toContain('Misdeal: on')
    expect(summary).toContain('Brent rule: on')
  })

  it('renders misdeal and brent_rule stored as 0 or false as off', () => {
    expect(formatSettingsSummary({
      no_pick_variant: 'doublers',
      reveal_partner: false,
      double_on_bump: false,
      misdeal: 0,
      brent_rule: false,
    })).toBe('Doublers · Partner: hidden · DOB: off · Johnny Blitzing: off · Misdeal: off · Brent rule: off')
  })
})
