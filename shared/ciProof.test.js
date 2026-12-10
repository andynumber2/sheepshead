import { it, expect } from 'vitest'

it('fails on purpose to prove CI blocks merging', () => {
  expect(true).toBe(false)
})
