import { readSettings } from '@shared/gameSettings.js'
import { words } from '../lib/wording.js'

const ON_OFF = [{ value: true, label: words.on }, { value: false, label: words.off }]
const YES_NO = [{ value: false, label: words.no }, { value: true, label: words.yes }]
const VARIANTS = ['doublers', 'leasters', 'schwanzers'].map(value => ({ value, label: words.variants[value] }))

function option(key, group, values, defaultValue, ruleId, describe = () => words.describe[key]) {
  return { key, group, name: words.options[key], values, defaultValue, ruleId, describe }
}

// Every game option, in the order it is shown. `defaultValue` is what a new
// game starts with, the same as the server uses.
export const OPTIONS = [
  option('no_pick_variant', 'basics', VARIANTS, 'doublers', 'everyone-passes', value => words.describe[value]),
  option('reveal_partner', 'basics', YES_NO, false, 'show-partner'),
  option('double_on_bump', 'house', ON_OFF, true, 'double-on-the-bump'),
  option('johnny_blitz', 'house', ON_OFF, false, 'johnny-blitz'),
  option('misdeal', 'house', ON_OFF, true, 'misdeal'),
  option('brent_rule', 'house', ON_OFF, true, 'brent-rule'),
]

export const DEFAULT_SETTINGS = Object.fromEntries(OPTIONS.map(o => [o.key, o.defaultValue]))

// The six option values of a game, with the server's reading of missing keys.
export function optionValues(settings) {
  const read = readSettings(settings)
  return Object.fromEntries(OPTIONS.map(o => [o.key, read[o.key] ?? o.defaultValue]))
}

export function changedFromDefaults(settings) {
  const values = optionValues(settings)
  return OPTIONS.filter(o => values[o.key] !== o.defaultValue)
}

export function optionValueLabel(option, settings) {
  const value = optionValues(settings)[option.key]
  return option.values.find(v => v.value === value)?.label ?? String(value)
}

// "Leasters, Johnny Blitz": only what differs from the defaults.
export function changesSummary(settings) {
  return changedFromDefaults(settings).map(o => {
    const label = optionValueLabel(o, settings)
    if (o.key === 'no_pick_variant') return label
    if (label === words.on) return o.name
    return `${o.name}: ${label}`
  }).join(', ')
}
