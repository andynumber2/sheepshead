import { readSettings } from './gameSettings.js'

const VARIANT_LABELS = {
  leasters: 'Leasters',
  doublers: 'Doublers',
  schwanzers: 'Schwanzers',
}

function onOff(value) {
  if (value) return 'on'
  return 'off'
}

/**
 * Returns a single-line summary of the game settings, used both in the
 * play-history log line and as the on-screen settings summary. Every
 * setting is always rendered: callers rely on the body being a full
 * snapshot, not a diff. Missing keys render as their read defaults.
 *
 * Example: "Leasters · Partner: shown · DOB: on · Johnny Blitzing: off · Misdeal: on · Brent rule: on"
 */
export function formatSettingsSummary(rawSettings) {
  const settings = readSettings(rawSettings)
  const variant = VARIANT_LABELS[settings.no_pick_variant] ?? settings.no_pick_variant
  let partner = 'hidden'
  if (settings.reveal_partner) partner = 'shown'
  return [
    variant,
    `Partner: ${partner}`,
    `DOB: ${onOff(settings.double_on_bump)}`,
    `Johnny Blitzing: ${onOff(settings.johnny_blitz)}`,
    `Misdeal: ${onOff(settings.misdeal)}`,
    `Brent rule: ${onOff(settings.brent_rule)}`,
  ].join(' · ')
}
