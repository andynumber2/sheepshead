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
    async show(response) { hook.rerender({ game: response }); await settle() },
    async poll() { await this.show(game.response('1')) },
  }
}
const untilTricks = n => game.stepUntil(g => g.state.tricks.length === n && g.state.phase === 'playing')
const untilHand = n => game.stepUntil(g => g.lastHand === n, 200)
const ids = trick => trick.map(p => p.card.id)
const passAll = () => { for (let i = 0; i < 5; i++) game.act('pass', game.actor) }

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
    // The table still shows hand 1, so hand 2's last trick is not put on it.
    expect(flow.now.hold).toBeNull()
    expect(flow.now.shown.state.handNumber).toBe(3)
    expect(flow.now.result.digest.handNumber).toBe(2)
    expect(flow.now.result.missed).toBe(1)
  })

  describe('a second hand that ends while the first result is still loading', () => {
    async function endTwice(secondHand) {
      start()
      untilTricks(5)
      const flow = follow()
      untilHand(1)
      const first = game.digest(1)
      let answer
      api.recap.getDigest.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
      await flow.poll()
      secondHand()
      await flow.poll()
      await act(async () => answer(first))
      await wait(TRICK_HOLD_MS)
      await flow.poll()
      await wait(TRICK_HOLD_MS)
      return flow
    }

    test('the first is counted', async () => {
      const flow = await endTwice(() => untilHand(2))
      expect(flow.now.result.digest.handNumber).toBe(2)
      expect(flow.now.result.missed).toBe(1)
    })

    test('the first is shown when the second was a Doubler', async () => {
      const flow = await endTwice(() => { for (let i = 0; i < 5; i++) game.act('pass', game.actor) })
      expect(flow.now.result.digest.handNumber).toBe(1)
      expect(flow.now.result.missed).toBe(0)
    })
  })

  test('a result that could not be loaded appears once the connection is back', async () => {
    start()
    untilTricks(5)
    const flow = follow()
    untilHand(1)
    api.recap.getDigest.mockRejectedValue(new TypeError('Failed to fetch'))
    await flow.poll()
    await wait(1500)
    expect(flow.now.shown.state.handNumber).toBe(2)
    expect(flow.now.paused).toBe(false)
    api.recap.getDigest.mockImplementation(async (id, n) => game.digest(n))
    await flow.poll()
    expect(flow.now.result.digest.handNumber).toBe(1)
  })

  test('a recap request that never answers does not hold the table', async () => {
    start()
    untilTricks(5)
    const flow = follow()
    untilHand(1)
    api.recap.getDigest.mockReturnValue(new Promise(() => {}))
    await flow.poll()
    for (let i = 0; i < 20; i++) await wait(1000)
    expect(flow.now.shown.state.handNumber).toBe(2)
    expect(flow.now.paused).toBe(false)
  })

  test('an old response that arrives late does not bring a closed result back', async () => {
    start()
    untilTricks(5)
    const flow = follow()
    const late = game.response('1')
    untilHand(1)
    await flow.poll()
    await wait(TRICK_HOLD_MS)
    act(() => flow.now.closeResult())
    await flow.show(late)
    expect(flow.now.shown.state.handNumber).toBe(2)
    await flow.poll()
    expect(flow.now.result).toBeNull()
  })

  test('a Doubler never closes a result; it is announced once the result is closed', async () => {
    start({ settings: { no_pick_variant: 'doublers' } })
    const flow = follow()
    passAll()
    await flow.poll()
    act(() => flow.now.closeNotice())
    untilHand(2)
    await flow.poll()
    await wait(TRICK_HOLD_MS)
    passAll()
    await flow.poll()
    expect(flow.now.result.digest.handNumber).toBe(2)
    expect(flow.now.result.missed).toBe(0)
    act(() => flow.now.closeResult())
    expect(flow.now.notice).toEqual({ kind: 'doubler', times: 2 })
    expect(flow.now.paused).toBe(true)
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

describe('whether the player is caught up with the table', () => {
  test('yes, on the first look at a game and during a hand', async () => {
    start()
    untilTricks(1)
    const flow = follow()
    await settle()
    expect(flow.now.caughtUp).toBe(true)
    game.step()
    await flow.poll()
    expect(flow.now.caughtUp).toBe(true)
  })

  test('not from the moment a hand has ended until its result is closed', async () => {
    start()
    untilTricks(5)
    const seen = []
    const hook = renderHook(props => {
      const flow = useTableFlow(props.game)
      seen.push({ lastHand: props.game.last_hand_number, caughtUp: flow.caughtUp })
      return flow
    }, { initialProps: { game: game.response('1') } })
    await settle()
    untilHand(1)
    hook.rerender({ game: game.response('1') })
    await settle()
    await wait(TRICK_HOLD_MS)
    expect(hook.result.current.result).not.toBeNull()
    const afterTheEnd = seen.filter(s => s.lastHand === 1)
    expect(afterTheEnd.length).toBeGreaterThan(1)
    expect(afterTheEnd.some(s => s.caughtUp)).toBe(false)
    act(() => hook.result.current.closeResult())
    expect(hook.result.current.caughtUp).toBe(true)
  })

  test('not while a finished trick or a notice shows', async () => {
    start({ settings: { no_pick_variant: 'leasters' } })
    const flow = follow()
    passAll()
    await flow.poll()
    expect(flow.now.notice).toEqual({ kind: 'leaster' })
    expect(flow.now.caughtUp).toBe(false)
    act(() => flow.now.closeNotice())
    expect(flow.now.caughtUp).toBe(true)
    untilTricks(1)
    await flow.poll()
    expect(flow.now.hold).not.toBeNull()
    expect(flow.now.caughtUp).toBe(false)
  })

  test('not while the result cannot be loaded, and yes once it is given up', async () => {
    start()
    untilTricks(5)
    const flow = follow()
    await settle()
    api.recap.getDigest.mockRejectedValue(new Error('offline'))
    untilHand(1)
    for (let i = 0; i < 9; i++) {
      await flow.poll()
      expect(flow.now.caughtUp).toBe(false)
    }
    await flow.poll()
    expect(flow.now.caughtUp).toBe(true)
  })
})

describe('a hand nobody picked is announced', () => {
  test('a Doubler keeps the old cards on the table until it is closed', async () => {
    start()
    const flow = follow()
    passAll()
    await flow.poll()
    expect(flow.now.notice).toEqual({ kind: 'doubler', times: 2 })
    expect(flow.now.oldHand).toBe(true)
    expect(flow.now.paused).toBe(true)
    await flow.poll()
    expect(flow.now.shown.state.handNumber).toBe(1)
    act(() => flow.now.closeNotice())
    expect(flow.now.notice).toBeNull()
    expect(flow.now.oldHand).toBe(false)
    expect(flow.now.paused).toBe(false)
    expect(flow.now.shown.state.handNumber).toBe(2)
  })

  test('a second Doubler behind the panel raises the number on it', async () => {
    start()
    const flow = follow()
    passAll()
    await flow.poll()
    passAll()
    await flow.poll()
    expect(flow.now.notice).toEqual({ kind: 'doubler', times: 4 })
    act(() => flow.now.closeNotice())
    expect(flow.now.shown.state.handNumber).toBe(3)
  })

  test('two Doublers between two polls are announced once', async () => {
    start()
    const flow = follow()
    passAll()
    passAll()
    await flow.poll()
    expect(flow.now.notice).toEqual({ kind: 'doubler', times: 4 })
  })

  test('a hand that is played to its end behind the panel shows its result instead', async () => {
    start()
    const flow = follow()
    passAll()
    await flow.poll()
    untilHand(2)
    await flow.poll()
    expect(flow.now.result.digest.handNumber).toBe(2)
    expect(flow.now.notice).toBeNull()
    expect(flow.now.oldHand).toBe(false)
    expect(flow.now.shown.state.handNumber).toBe(3)
  })

  test('a game that pauses behind the panel lets go of the old hand', async () => {
    start()
    const flow = follow()
    passAll()
    await flow.poll()
    await flow.show({ ...game.response('1'), status: 'waiting', state: null })
    expect(flow.now.notice).toBeNull()
    expect(flow.now.shown.status).toBe('waiting')
  })

  test('a Leaster is announced before its first card, once', async () => {
    start({ settings: { no_pick_variant: 'leasters' } })
    const flow = follow()
    passAll()
    await flow.poll()
    expect(flow.now.notice).toEqual({ kind: 'leaster' })
    expect(flow.now.oldHand).toBe(false)
    expect(flow.now.paused).toBe(true)
    act(() => flow.now.closeNotice())
    await flow.poll()
    expect(flow.now.notice).toBeNull()
    expect(flow.now.paused).toBe(false)
  })

  test('opening the page during a Leaster, or after a Doubler, announces nothing', async () => {
    start({ settings: { no_pick_variant: 'leasters' } })
    passAll()
    const leaster = follow()
    await leaster.poll()
    expect(leaster.now.notice).toBeNull()
    start()
    passAll()
    const doubler = follow()
    await doubler.poll()
    expect(doubler.now.notice).toBeNull()
  })
})
