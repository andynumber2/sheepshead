import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({ api: { games: { action: vi.fn() } } }))

import { useFirstLead } from './useFirstLead.js'
import { api } from '../lib/api.js'

const START = 1_800_000_000_000
const response = (firstLead, handNumber = 2) => ({ id: 7, state: { handNumber, firstLead } })
const waiting = (msLeft, waitsForYou = false) => ({ msLeft, waitsForYou })
let refresh
let hidden

function follow(firstLead, { caughtUp = true, handNumber = 2 } = {}) {
  const hook = renderHook(props => useFirstLead({ gameId: '7', refresh, ...props }), {
    initialProps: { game: response(firstLead, handNumber), caughtUp },
  })
  return {
    get now() { return hook.result.current },
    async poll(next, options = {}) {
      hook.rerender({ game: response(next, options.handNumber ?? handNumber), caughtUp: options.caughtUp ?? caughtUp })
      await act(async () => {})
    },
  }
}
const sent = () => api.games.action.mock.calls
const later = ms => act(async () => { vi.setSystemTime(Date.now() + ms) })

beforeEach(() => {
  vi.useFakeTimers({ now: START })
  hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  refresh = vi.fn(async () => {})
  api.games.action.mockReset().mockResolvedValue({ ok: true })
})
afterEach(() => {
  hidden.mockRestore()
  vi.useRealTimers()
})

describe('telling the server that this player is at the table', () => {
  test('once, naming the hand, and then asking for the new time', async () => {
    let arrive
    api.games.action.mockReturnValueOnce(new Promise(resolve => { arrive = resolve }))
    const lead = follow(waiting(30000, true))
    expect(sent()).toEqual([['7', 'at_table', { hand_number: 2 }]])
    await lead.poll(waiting(29000, true))
    expect(refresh).not.toHaveBeenCalled()
    await act(async () => { arrive({ ok: true }) })
    expect(refresh).toHaveBeenCalledTimes(1)
    await lead.poll(waiting(9000))
    expect(sent()).toHaveLength(1)
  })

  // A player who takes their seat back and leaves again restarts the wait.
  test('again if the server still waits after it answered', async () => {
    const lead = follow(waiting(30000, true))
    await act(async () => {})
    await lead.poll(waiting(28000, true))
    expect(sent()).toHaveLength(2)
  })

  test('only when the table waits for this player', async () => {
    const lead = follow(waiting(30000))
    await lead.poll(null)
    await lead.poll(undefined)
    expect(sent()).toHaveLength(0)
  })

  test('not before the player is caught up', async () => {
    const lead = follow(waiting(30000, true), { caughtUp: false })
    await lead.poll(waiting(28000, true))
    expect(sent()).toHaveLength(0)
    await lead.poll(waiting(26000, true), { caughtUp: true })
    expect(sent()).toHaveLength(1)
  })

  test('not from a tab nobody is looking at', async () => {
    hidden.mockReturnValue(true)
    const lead = follow(waiting(30000, true))
    await act(async () => {})
    expect(sent()).toHaveLength(0)
    hidden.mockReturnValue(false)
    await lead.poll(waiting(28000, true))
    expect(sent()).toHaveLength(1)
  })

  test('again on the next poll when it did not get through', async () => {
    api.games.action.mockRejectedValueOnce(new Error('offline'))
    const lead = follow(waiting(30000, true))
    await act(async () => {})
    await lead.poll(waiting(28000, true))
    expect(sent()).toHaveLength(2)
  })

  test('again for the next hand', async () => {
    const lead = follow(waiting(30000, true))
    await act(async () => {})
    await lead.poll(waiting(30000, true), { handNumber: 3 })
    expect(sent()[1]).toEqual(['7', 'at_table', { hand_number: 3 }])
  })
})

describe('when the time is up', () => {
  test('is counted from the answer', () => {
    const { now } = follow(waiting(8000))
    expect(now).toEqual({ handNumber: 2, endsAt: START + 8000, waitsForYou: false })
  })

  test('there is no end without a wait', async () => {
    const lead = follow(null)
    expect(lead.now.endsAt).toBeNull()
    await lead.poll(waiting(8000))
    await lead.poll(null)
    expect(lead.now.endsAt).toBeNull()
  })

  test('it follows a shorter and a longer time', async () => {
    const lead = follow(waiting(25000))
    await lead.poll(waiting(10000))
    expect(lead.now.endsAt).toBe(START + 10000)
    await lead.poll(waiting(10301))
    expect(lead.now.endsAt).toBe(START + 10301)
  })

  test('a slow answer does not move it', async () => {
    const lead = follow(waiting(10000))
    await lead.poll(waiting(10300))
    expect(lead.now.endsAt).toBe(START + 10000)
  })

  test('it stays put once it has passed', async () => {
    const lead = follow(waiting(1000))
    await later(3000)
    await lead.poll(waiting(0))
    expect(lead.now.endsAt).toBe(START + 1000)
  })

  test('the server can end it early', async () => {
    const lead = follow(waiting(10000))
    await later(2000)
    await lead.poll(waiting(0))
    expect(lead.now.endsAt).toBe(START + 2000)
  })

  test('a new hand starts over', async () => {
    const lead = follow(waiting(10000))
    await lead.poll(waiting(10100), { handNumber: 3 })
    expect(lead.now).toEqual({ handNumber: 3, endsAt: START + 10100, waitsForYou: false })
  })
})
