import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useGameState } from './useGameState.js'

function mockApi(states) {
  // states: array of game objects to return on successive calls
  let i = 0
  return vi.fn(async () => {
    const next = states[Math.min(i, states.length - 1)]
    i += 1
    return next
  })
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'visible',
  })
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => false,
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useGameState', () => {
  it('polls every 2000ms when game status is active', async () => {
    const fetchGame = mockApi([{ id: 1, status: 'active' }])
    renderHook(() => useGameState('1', fetchGame))

    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(1))

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchGame).toHaveBeenCalledTimes(2)

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchGame).toHaveBeenCalledTimes(3)
  })

  it('polls every 5000ms when game status is waiting', async () => {
    const fetchGame = mockApi([{ id: 1, status: 'waiting' }])
    renderHook(() => useGameState('1', fetchGame))

    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(1))

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchGame).toHaveBeenCalledTimes(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(fetchGame).toHaveBeenCalledTimes(2)

    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(fetchGame).toHaveBeenCalledTimes(3)
  })

  it('does not poll when game status is complete', async () => {
    const fetchGame = mockApi([{ id: 1, status: 'complete' }])
    renderHook(() => useGameState('1', fetchGame))

    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(1))

    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(fetchGame).toHaveBeenCalledTimes(1)
  })

  it('reconfigures interval when game status changes between fetches', async () => {
    const fetchGame = vi.fn()
      .mockResolvedValueOnce({ id: 1, status: 'waiting' })
      .mockResolvedValueOnce({ id: 1, status: 'active' })
      .mockResolvedValueOnce({ id: 1, status: 'active' })
      .mockResolvedValue({ id: 1, status: 'complete' })

    renderHook(() => useGameState('1', fetchGame))
    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(1))

    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(fetchGame).toHaveBeenCalledTimes(2)

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchGame).toHaveBeenCalledTimes(3)

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchGame).toHaveBeenCalledTimes(4)

    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(fetchGame).toHaveBeenCalledTimes(4)
  })

  it('stops polling when document becomes hidden, resumes (with immediate fetch) when visible', async () => {
    const fetchGame = mockApi([{ id: 1, status: 'active' }])
    renderHook(() => useGameState('1', fetchGame))

    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(1))

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchGame).toHaveBeenCalledTimes(2)

    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(fetchGame).toHaveBeenCalledTimes(2)

    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(3))

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchGame).toHaveBeenCalledTimes(4)
  })

  it('clears the interval and removes visibilitychange listener on unmount', async () => {
    const fetchGame = mockApi([{ id: 1, status: 'active' }])
    const removeSpy = vi.spyOn(document, 'removeEventListener')
    const { unmount } = renderHook(() => useGameState('1', fetchGame))

    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(1))

    unmount()
    expect(removeSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function))

    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(fetchGame).toHaveBeenCalledTimes(1)
  })

  it('cancels the old interval and starts a new fetch when gameId changes', async () => {
    const fetchGame = vi.fn(async (id) => ({ id: Number(id), status: 'active' }))
    const { rerender } = renderHook(
      ({ id }) => useGameState(id, fetchGame),
      { initialProps: { id: '1' } }
    )

    await waitFor(() => expect(fetchGame).toHaveBeenCalledWith('1'))

    rerender({ id: '2' })
    await waitFor(() => expect(fetchGame).toHaveBeenCalledWith('2'))

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    const callsForGame2 = fetchGame.mock.calls.filter(([id]) => id === '2').length
    expect(callsForGame2).toBeGreaterThanOrEqual(2)
  })

  it('refresh() triggers an immediate fetch without disturbing cadence', async () => {
    const fetchGame = mockApi([{ id: 1, status: 'active' }])
    const { result } = renderHook(() => useGameState('1', fetchGame))

    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(1))

    await act(async () => { await result.current.refresh() })
    expect(fetchGame).toHaveBeenCalledTimes(2)

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchGame).toHaveBeenCalledTimes(3)
  })
})

describe('useGameState when nothing happens', () => {
  const IDLE_MS = 180000
  const active = (extra = {}) => ({ id: 1, status: 'active', ...extra })
  const wait = ms => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  const fire = (target, type) => act(async () => { target.dispatchEvent(new Event(type, { bubbles: true })) })
  const setHidden = async hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    await fire(document, 'visibilitychange')
  }

  // Counts the fetches made while `run` runs.
  async function fetchesDuring(fetchGame, run) {
    const before = fetchGame.mock.calls.length
    await run()
    return fetchGame.mock.calls.length - before
  }

  // `answer.now` is what the server says; a test changes it to change the game.
  async function open(first = active(), keepsNormalRate) {
    const answer = { now: first }
    const fetchGame = vi.fn(async () => {
      if (answer.now instanceof Error) throw answer.now
      return structuredClone(answer.now)
    })
    const view = renderHook(() => useGameState('1', fetchGame, keepsNormalRate))
    await waitFor(() => expect(fetchGame).toHaveBeenCalledTimes(1))
    return { answer, fetchGame, ...view }
  }

  async function openSlow(...args) {
    const opened = await open(...args)
    await wait(IDLE_MS + 5000)
    return opened
  }

  it('slows to 10 seconds after 3 minutes without a change', async () => {
    const { fetchGame } = await open()
    await wait(IDLE_MS - 10000)
    expect(await fetchesDuring(fetchGame, () => wait(4000))).toBe(2)
    await wait(11000)
    expect(await fetchesDuring(fetchGame, () => wait(10000))).toBe(1)
    expect(await fetchesDuring(fetchGame, () => wait(30000))).toBe(3)
  })

  // A start can deal, pick and call in one step, and then only 5 seconds are left to crack.
  it('a waiting game does not slow down', async () => {
    const { fetchGame } = await openSlow({ id: 1, status: 'waiting' })
    expect(await fetchesDuring(fetchGame, () => wait(30000))).toBe(6)
  })

  it('a changed answer brings back the normal rate', async () => {
    const { answer, fetchGame } = await openSlow()
    answer.now = active({ hand: 2 })
    expect(await fetchesDuring(fetchGame, () => wait(10000))).toBeGreaterThanOrEqual(1)
    expect(await fetchesDuring(fetchGame, () => wait(10000))).toBe(5)
  })

  it.each(['pointerdown', 'keydown'])('%s asks at once and brings back the normal rate', async type => {
    const { fetchGame } = await openSlow()
    expect(await fetchesDuring(fetchGame, () => fire(document.body, type))).toBe(1)
    expect(await fetchesDuring(fetchGame, () => wait(2000))).toBe(1)
    expect(await fetchesDuring(fetchGame, () => wait(10000))).toBe(5)
  })

  it('notices a tap even when a component stops the event', async () => {
    const { fetchGame } = await openSlow()
    const button = document.body.appendChild(document.createElement('button'))
    button.addEventListener('pointerdown', e => e.stopPropagation())
    expect(await fetchesDuring(fetchGame, () => fire(button, 'pointerdown'))).toBe(1)
    button.remove()
  })

  it('a tap at the normal rate does not add a fetch', async () => {
    const { fetchGame } = await open()
    await wait(1000)
    expect(await fetchesDuring(fetchGame, () => fire(document.body, 'pointerdown'))).toBe(0)
    expect(await fetchesDuring(fetchGame, () => wait(1000))).toBe(1)
  })

  it('a tap keeps a quiet game at the normal rate for 3 more minutes', async () => {
    const { fetchGame } = await open()
    await wait(IDLE_MS - 10000)
    await fire(document.body, 'pointerdown')
    await wait(IDLE_MS - 10000)
    expect(await fetchesDuring(fetchGame, () => wait(4000))).toBe(2)
  })

  it('a tap brings back the normal rate even if that request fails', async () => {
    const { answer, fetchGame } = await openSlow()
    answer.now = new Error('offline')
    expect(await fetchesDuring(fetchGame, () => fire(document.body, 'pointerdown'))).toBe(1)
    expect(await fetchesDuring(fetchGame, () => wait(4000))).toBe(2)
  })

  it('refresh() that finds a change brings back the normal rate', async () => {
    const { answer, fetchGame, result } = await openSlow()
    answer.now = active({ hand: 2 })
    await act(async () => { await result.current.refresh() })
    expect(await fetchesDuring(fetchGame, () => wait(2000))).toBe(1)
  })

  it('coming back to the tab starts at the normal rate', async () => {
    const { fetchGame } = await openSlow()
    await setHidden(true)
    expect(await fetchesDuring(fetchGame, () => wait(30000))).toBe(0)
    expect(await fetchesDuring(fetchGame, () => setHidden(false))).toBe(1)
    expect(await fetchesDuring(fetchGame, () => wait(4000))).toBe(2)
  })

  it('a tap or a refresh in a hidden tab does not start polling', async () => {
    const { fetchGame, result } = await openSlow()
    await setHidden(true)
    await fire(document.body, 'keydown')
    await act(async () => { await result.current.refresh() })
    expect(await fetchesDuring(fetchGame, () => wait(30000))).toBe(0)
  })

  it('does not slow down while keepsNormalRate says so', async () => {
    const keepsNormalRate = vi.fn(() => true)
    const { fetchGame } = await openSlow(active(), keepsNormalRate)
    expect(await fetchesDuring(fetchGame, () => wait(10000))).toBe(5)
    expect(keepsNormalRate).toHaveBeenCalledWith(active())
  })

  it('slows down after 10 minutes even if keepsNormalRate says not to', async () => {
    const { fetchGame } = await open(active(), () => true)
    await wait(590000)
    expect(await fetchesDuring(fetchGame, () => wait(4000))).toBe(2)
    await wait(11000)
    expect(await fetchesDuring(fetchGame, () => wait(30000))).toBe(3)
    expect(await fetchesDuring(fetchGame, () => fire(document.body, 'pointerdown'))).toBe(1)
    expect(await fetchesDuring(fetchGame, () => wait(10000))).toBe(5)
  })

  it('hands over a new object for an unchanged answer', async () => {
    const { result } = await open()
    const first = result.current.game
    await wait(2000)
    expect(result.current.game).toEqual(first)
    expect(result.current.game).not.toBe(first)
  })

  it('removes its listeners on unmount', async () => {
    const { fetchGame, unmount } = await openSlow()
    unmount()
    const count = await fetchesDuring(fetchGame, async () => {
      await fire(document.body, 'pointerdown')
      await fire(document.body, 'keydown')
      await wait(30000)
    })
    expect(count).toBe(0)
  })
})
