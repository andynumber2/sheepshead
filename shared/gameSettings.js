/**
 * Boolean game settings and the value each one takes when it is missing from
 * stored settings. These are the read defaults: a game created before a key
 * existed has no value for it. They are not always the create defaults
 * (games/index.js creates double_on_bump as true).
 */
export const BOOLEAN_SETTINGS = {
  is_test_mode: false,
  reveal_partner: false,
  double_on_bump: false,
  johnny_blitz: false,
  misdeal: true,
  brent_rule: true,
}

/**
 * Returns a copy of stored settings with every boolean key as a real boolean.
 * A missing (null or undefined) key takes its default; any other value is
 * read for truth, so SQLite's 1/0 become true/false. Other keys pass through.
 */
export function readSettings(raw) {
  const settings = { ...raw }
  for (const [key, defaultValue] of Object.entries(BOOLEAN_SETTINGS)) {
    const value = settings[key]
    if (value === null || value === undefined) {
      settings[key] = defaultValue
    } else {
      settings[key] = !!value
    }
  }
  return settings
}
