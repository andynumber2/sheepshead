// Replace player ids in log entries with usernames.
// New lines carry {{player:<id>}} markers. Older lines carry bare ids, which
// are only replaced after start-of-line, '(', ', ' or '! ' so hand numbers
// ("Hand 1 complete") and multipliers ("x1") are left alone.
const MARKER = /\{\{player:([^}]+)\}\}/g

export function resolveLogNames(entries, players) {
  const nameById = new Map(players.map(p => [String(p.user_id), p.username]))

  return entries.map(entry => {
    if (entry.includes('{{player:')) {
      return entry.replace(MARKER, (_, id) => nameById.get(id) ?? id)
    }
    let s = entry
    for (const p of players) {
      const uid = String(p.user_id)
      s = s.replace(new RegExp(`(^|\\(|, |! )${uid}\\b`, 'gm'), (_, lead) => lead + p.username)
    }
    return s
  })
}
