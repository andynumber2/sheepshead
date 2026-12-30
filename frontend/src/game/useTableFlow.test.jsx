import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({ api: { recap: { getDigest: vi.fn(), listHands: vi.fn() } } }))

import { useTableFlow, TRICK_HOLD_MS } from './useTableFlow.js'
import { api } from '../lib/api.js'
import { FakeGame, PICK_DEAL } from './testGames.js'

let game
const settle = () => act(async () => {})
const wait = ms => act(() => vi.advanceTimersByTimeAsync(ms))

function start(options = {}) {
  game = new FakeGame({ deal: PICK_DEAL, ...options })
  game.alwaysPicks = 1
  api.recap.getDigest.mockImplementation(async (id, n) => game.digest(n))
  api.recap.listHands.mockImplementation(async () => game.history())
}
function follow() {
  const hook = renderHook(props => useTableFlow(props.game), { initialProps: { game: game.response('1') } })
  return {
    get now() { return hook.result.current },
    async poll() { hook.rerender({ game: game.response('1') }); await settle() },
  }
}
const untilTricks = n => game.stepUntil(g => g.state.tricks.length === n && g.state.phase === 'playing')
const untilHand = n => game.stepUntil(g => g.lastHand === n, 200)
const ids = trick => trick.map(p => p.card.id)

beforeEach(() => {
  vi.useFakeTimers()
  api.recap.getDigest.mockReset()
  api.recap.listHands.mockReset()
})
afterEach(() => { vi.useRealTimers() })

describe('a finished trick', () => {
  test('stays on the table for the hold time with its winner and points, then clears', async () => {
    start()
    game.stepUntil(g => g.state.currentTrick.length === 4)
    const flow = follow()
    game.step()
    await flow.poll()
    expect(flow.now.trick).toHaveLength(5)
    expect(flow.now.hold).toMatchObject({ winnerId: game.state.tricks[0].winner })
    expect(flow.now.hold.points).toBeGreaterThanOrEqual(0)
    expect(flow.now.paused).toBe(true)
    await wait(TRICK_HOLD_MS - 1)
    expect(flow.now.trick).toHaveLength(5)
    await wait(1)
    expect(flow.now.trick).toEqual([])
    expect(flow.now.paused).toBe(false)
  })

  test('cards of the next trick wait until it clears', async () => {
    start()
    game.stepUntil(g => g.state.currentTrick.length === 4)
    const flow = follow()
    game.step()
    const finished = ids(game.state.lastTrick)
    await flow.poll()
    game.step()
    await flow.poll()
    expect(ids(flow.now.trick)).toEqual(finished)
    await wait(TRICK_HOLD_MS)
    expect(flow.now.trick).toHaveLength(1)
  })

  test('is not held when the page opens on it, or when a play is undone', async () => {
    start()
    untilTricks(2)
    const flow = follow()
    await settle()
    expect(flow.now.hold).toBeNull()
    game.state.tricks.pop()
    await flow.poll()
    expect(flow.now.hold).toBeNull()
  })
})

describe('the end of a hand', () => {
  test('shows the final trick on the old table, then the result, while the next hand is already dealt', async () => {
    start()
    game.stepUntil(g => g.state.tricks.length === 5 && g.state.currentTrick.length === 4)
    const flow = follow()
    game.step()
    const last = ids(game.state.lastTrick)
    await flow.poll()
    expect(flow.now.shown.state.handNumber).toBe(1)
    expect(ids(flow.now.trick)).toEqual(last)
    // It is trick 6 that is shown, and the last card has left the hand.
    expect(flow.now.shown.state.tricks).toHaveLength(6)
    expect(flow.now.shown.state.hands['1']).toEqual([])
    expect(flow.now.result).toBeNull()
    await wait(TRICK_HOLD_MS)
    expect(flow.now.result.digest.handNumber).toBe(1)
    expect(flow.now.result.missed).toBe(0)
    expect(flow.now.shown.state.handNumber).toBe(2)
    expect(flow.now.paused).toBe(true)
  })

  test('the result stays until it is closed', async () => {
    start()
    untilTricks(5)
    const flow = follow()
    untilHand(1)
    await flow.poll()
    await wait(TRICK_HOLD_MS)
    await wait(60_000)
    await flow.poll()
    expect(flow.now.result).not.toBeNull()
    act(() => flow.now.closeResult())
    expect(flow.now.result).toBeNull()
    expect(flow.now.paused).toBe(false)
  })

  test('opening the game later in the next hand shows no old result', async () => {
    start()
    untilHand(1)
    const flow = follow()
    await flow.poll()
    expect(flow.now.result).toBeNull()
    expect(api.recap.getDigest).not.toHaveBeenCalled()
  })

  test('a second hand that ends behind the panel replaces it and counts the first', async () => {
    start()
    untilTricks(5)
    const flow = follow()
    untilHand(1)
    await flow.poll()
    await wait(TRICK_HOLD_MS)
    untilHand(2)
    await flow.poll()
    expect(flow.now.result.digest.handNumber).toBe(2)
    expect(flow.now.result.missed).toBe(1)
  })

  test('two hands that end between two polls: the newest shows, the other is counted', async () => {
    start()
    untilTricks(5)
    const flow = follow()
    untilHand(2)
    await flow.poll()
    await wait(TRICK_HOLD_MS)
    expect(flow.now.result.digest.handNumber).toBe(2)
    expect(flow.now.result.missed).toBe(1)
  })

  test('a Doubler never opens the panel, and never closes one', async () => {
    start({ settings: { no_pick_variant: 'doublers' } })
    const passAll = () => { for (let i = 0; i < 5; i++) game.act('pass', game.actor) }
    const flow = follow()
    passAll()
    await flow.poll()
    expect(flow.now.result).toBeNull()
    expect(flow.now.shown.state.doublerMultiplier).toBe(2)
    untilHand(2)
    await flow.poll()
    await wait(TRICK_HOLD_MS)
    passAll()
    await flow.poll()
    expect(flow.now.result.digest.handNumber).toBe(2)
    expect(flow.now.result.missed).toBe(0)
  })

  test('a Schwanzer opens the panel at once: there is no trick to show', async () => {
    start({ settings: { no_pick_variant: 'schwanzers' } })
    const flow = follow()
    for (let i = 0; i < 5; i++) game.act('pass', game.actor)
    await flow.poll()
    expect(flow.now.result.digest.result.kind).toBe('schwanzer')
  })

  test('if the result cannot be loaded, the table moves on to the new hand', async () => {
    start()
    untilTricks(5)
    const flow = follow()
    untilHand(1)
    api.recap.getDigest.mockRejectedValue(new Error('Failed to load recap.'))
    await flow.poll()
    await wait(10_000)
    expect(flow.now.shown.state.handNumber).toBe(2)
    expect(flow.now.result).toBeNull()
    expect(flow.now.paused).toBe(false)
  })

  test('a game that pauses after the hand still shows the final trick and the result', async () => {
    start()
    game.pauseAfterHand = true
    untilTricks(5)
    const flow = follow()
    untilHand(1)
    await flow.poll()
    expect(flow.now.shown.status).toBe('active')
    expect(flow.now.trick).toHaveLength(5)
    await wait(TRICK_HOLD_MS)
    expect(flow.now.shown.status).toBe('waiting')
    expect(flow.now.result.digest.handNumber).toBe(1)
  })
})
