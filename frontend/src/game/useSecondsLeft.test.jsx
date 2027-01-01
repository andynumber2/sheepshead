import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSecondsLeft } from './useSecondsLeft.js'

const START = 1_800_000_000_000
let renders
const follow = endsAt => renderHook(props => { renders++; return useSecondsLeft(props.endsAt) }, { initialProps: { endsAt } })
const wait = ms => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => { renders = 0; vi.useFakeTimers({ now: START }) })
afterEach(() => { vi.useRealTimers() })

test('counts whole seconds down to zero, rounded up, and then stops', async () => {
  const { result } = follow(START + 2500)
  expect(result.current).toBe(3)
  await wait(500)
  expect(result.current).toBe(2)
  await wait(2000)
  expect(result.current).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

test('is zero without an end, and follows a new end at once', () => {
  const { result, rerender } = follow(null)
  expect(result.current).toBe(0)
  rerender({ endsAt: START + 8000 })
  expect(result.current).toBe(8)
})

test('draws again only when the number changes', async () => {
  follow(START + 8000)
  const before = renders
  await wait(750)
  expect(renders - before).toBeLessThanOrEqual(1)
})

test('a tab that slept goes straight to zero', async () => {
  const { result, rerender } = follow(null)
  rerender({ endsAt: START + 8000 })
  vi.setSystemTime(START + 60000)
  await wait(250)
  expect(result.current).toBe(0)
})
