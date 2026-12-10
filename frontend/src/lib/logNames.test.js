import { describe, it, expect } from 'vitest'
import { resolveLogNames } from './logNames.js'

const players = [
  { user_id: 26, username: 'Andy' },
  { user_id: 27, username: 'dang' },
]

function one(line, list = players) {
  return resolveLogNames([line], list)[0]
}

describe('resolveLogNames', () => {
  it('resolves every marker in a Schwanzer line', () => {
    expect(one('Schwanzer! Points — {{player:26}}: 4pts, {{player:27}}: 5pts. {{player:27}} had the most and loses.'))
      .toBe('Schwanzer! Points — Andy: 4pts, dang: 5pts. dang had the most and loses.')
  })

  it('leaves points and trick counts alone in a leaster line', () => {
    expect(one('Leaster! {{player:27}} wins with 26 points in 2 tricks.'))
      .toBe('Leaster! dang wins with 26 points in 2 tricks.')
  })

  it('still resolves old lines with a bare id', () => {
    expect(one('26 picked.')).toBe('Andy picked.')
  })

  it('does not touch hand numbers', () => {
    expect(one('--- Hand 26 complete ---')).toBe('--- Hand 26 complete ---')
  })

  it('inserts usernames literally', () => {
    const odd = [{ user_id: 26, username: 'a$&b' }]
    expect(one('{{player:26}} picked.', odd)).toBe('a$&b picked.')
    expect(one('26 picked.', odd)).toBe('a$&b picked.')
  })

  it('shows the bare id for an unknown player', () => {
    expect(one('{{player:99}} picked.')).toBe('99 picked.')
  })
})
