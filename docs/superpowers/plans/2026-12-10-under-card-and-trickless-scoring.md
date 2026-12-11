# Under Card and Trickless Scoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop hands from freezing when the picker's only remaining card is the under card (#226), and make only the picker pay when the picker team takes no tricks (#44).

**Architecture:** #226 adds the missing rule to `getLegalCards`, then removes the frontend's duplicate rule code so the browser calls the engine function. #44 is one new branch in `computeScores`. Each issue gets its own branch and PR from `origin/main`.

**Tech Stack:** JavaScript, React 18, Vitest, Testing Library

**Spec:** https://github.com/andynumber2/sheepshead/issues/226 and https://github.com/andynumber2/sheepshead/issues/44

## Decision for the reviewer

#226 asks for the same rule to be added to both copies of the legal-card logic. This plan instead **deletes the frontend copy** (`getLegalCardIds` in `GamePage.jsx`) and calls the engine's `getLegalCards`. Two copies drifting from the engine is how this kind of bug survives, and a mobile app can reuse the shared function. The cost is a slightly larger frontend change: three call sites.

## Global Constraints

- Changes to game rules in `shared/gameEngine.js` must also update `docs/RULES.md`.
- No em dashes in new text. No nested ternaries.
- `docs/BOTS.md` is not touched: `decidePlay` already returns `UNDER_CARD` when that is the only legal card.
- Out of scope: existing scores in the database are not recalculated. The new #44 rule applies to hands scored after deploy.
- Commit locally. Push and open PRs only with the user's approval.

## Review Focus

1. Picker holds the under card plus one regular card, and another suit is led: the under card stays illegal. (Task 1)
2. A human picker, not just a bot, finishes the stuck hand. (Task 2)
3. Picker takes no tricks but the partner takes one: not trickless, so the partner still pays. (Task 3)
4. Picker goes alone and takes no tricks: same score as today. (Task 3)
5. Trickless combined with other multipliers: the scores still sum to zero. (Task 3)

---

## PR 1: #226, branch `fix/226-under-card-stuck`

### Task 1: Engine rule

**Files:**
- Modify: `shared/gameEngine.js` (`getLegalCards`)
- Modify: `docs/RULES.md` ("Under card rules" list)
- Test: `shared/gameEngine.test.js` (`describe('getLegalCards')`)

**Interfaces:**
- Consumes: nothing
- Produces: `getLegalCards(state, userId)`, signature unchanged. It now returns `[{ id: 'UNDER_CARD', isUnderCard: true }]` for a following picker with no regular cards and an unplayed under card.

- [ ] **Step 1: Write the failing tests**

The first two tests use this state, which is trick 6 of the example in #226:

```js
const stuckState = () => lcs({
  phase: 'playing',
  pickOrder: ['p1', 'p2', 'p3', 'p4', 'p5'],
  currentLeader: 'p2',
  picker: 'p5',
  partner: 'p3',
  goingAlone: false,
  calledSuit: 'C',
  calledAce: { aceId: 'AC', suit: 'C', under: true },
  underCard: { id: '7D', suit: 'D', rank: '7', ownerId: 'p5', played: false },
  hands: { p1: [c('8', 'H')], p2: [], p3: [], p4: [], p5: [] },
  currentTrick: [
    { userId: 'p2', card: c('7', 'H') },
    { userId: 'p3', card: c('A', 'C') },
    { userId: 'p4', card: c('9', 'S') },
  ],
  tricks: ['p5', 'p5', 'p2', 'p5', 'p2'].map(winner => ({ leader: winner, plays: [], winner })),
  lastTrick: [],
  blind: [], buried: [], blitzes: [], log: [],
  doublerMultiplier: 1,
  handCrackMultiplier: 1,
})

it('following: under card is legal when it is the only card the picker has left', () => {
  expect(getLegalCards(stuckState(), 'p5').map(x => x.id)).toEqual(['UNDER_CARD'])
})

it('bot picker finishes the hand when only the under card is left', () => {
  const state = stuckState()
  const cardId = decidePlay(getPlayerView(state, 'p5'), 'p5')
  expect(cardId).toBe('UNDER_CARD')
  const done = playCard(playCard(state, 'p5', cardId), 'p1', '8H')
  expect(done.phase).toBe('scoring')
})

it('following: under card is not legal while the picker holds another card', () => {
  const state = stuckState()
  state.hands.p5 = [c('8', 'S')]
  expect(getLegalCards(state, 'p5').map(x => x.id)).toEqual(['8S'])
  expect(() => playCard(state, 'p5', 'UNDER_CARD')).toThrow('Under card can only be played')
})
```

- [ ] **Step 2: Run and confirm the first two fail**

Run: `npx vitest run shared/gameEngine.test.js`
Expected: the first fails with `[]`, the second with `no legal cards to play`. The third passes already: it guards against allowing the under card too early.

- [ ] **Step 3: Implement**

In `getLegalCards`, in the section for following a lead, widen the existing under card condition: return only the under card when the called suit was led **or** `handCards` is empty.

- [ ] **Step 4: Update `docs/RULES.md`**

Add to "Under card rules":

> - If the under card is the only card the picker has left, they may play it no matter which suit was led.

- [ ] **Step 5: Run and confirm everything passes**

Run: `npx vitest run`
Expected: PASS

- [ ] **Step 6: Commit**

`fix: allow the under card as the picker's last card (#226)`

### Task 2: Frontend uses the engine rule

**Files:**
- Modify: `frontend/src/pages/GamePage.jsx`
- Modify: `shared/gameEngine.js` (remove the "Mirrors getLegalCardIds" comment)
- Create: `frontend/src/pages/GamePage.test.jsx`

**Interfaces:**
- Consumes: `getLegalCards(state, userId)` from Task 1
- Produces: nothing used by later tasks

- [ ] **Step 1: Write the failing tests**

Mock `../hooks/useGameState.js` and `../lib/api.js`. Render `GamePage` as user `5`, with Task 1's `stuckState` using numeric string user ids. Set `is_test_mode: false`. Two tests:

1. `auto-plays the under card when it is the human picker's last card`: with fake timers, advance 500 ms, then expect
   `api.games.action` toHaveBeenCalledWith `(gameId, 'play_card', { cardId: 'UNDER_CARD' }, null)`.
2. `clicking the under card plays it`: click the card labeled `Under card` before the timer fires, then expect the same call.

- [ ] **Step 2: Run and confirm both fail**

Run: `npm test -w frontend`
Expected: both FAIL because `api.games.action` was not called

- [ ] **Step 3: Implement**

Delete `getLegalCardIds`. At its three call sites, use `getLegalCards(state, <same user id>).map(c => c.id)`. In the auto-play effect, remove the local `hand` that only fed the old call. Replace the now unused `effectiveSuit` import.

- [ ] **Step 4: Run and confirm everything passes**

Run: `npm test`, then `npm run build`
Expected: PASS, and the build succeeds

- [ ] **Step 5: Commit**

`refactor: use the engine's legal-card rules in the frontend (#226)`

PR body includes `Closes #226`.

---

## PR 2: #44, branch `fix/44-trickless-scoring` from `origin/main`

### Task 3: Only the picker pays when trickless

**Files:**
- Modify: `shared/gameEngine.js` (`computeScores`)
- Modify: `docs/RULES.md` (section 5, Scoring)
- Test: `shared/gameEngine.test.js` (`describe('computeScores')`)

**Interfaces:**
- Consumes: nothing
- Produces: `computeScores(state)`, signature unchanged

- [ ] **Step 1: Write the failing tests**

```js
describe('picker team takes no tricks', () => {
  const trickless = () => ['p3', 'p3', 'p4', 'p4', 'p5', 'p5'].map(w => makeTrick(w, []))

  it('only the picker pays', () => {
    expect(computeScores(baseState(trickless())))
      .toEqual({ p1: -9, p2: 0, p3: 3, p4: 3, p5: 3 })
  })

  it('applies every multiplier to the picker', () => {
    // schwarz 3 x doubler 2 x crack 2 x blitz 2 x DOB 2 = 48
    const scores = computeScores(baseState(trickless(), {
      doublerMultiplier: 2,
      handCrackMultiplier: 2,
      blitzes: [{ userId: 'p1', type: 'black' }],
      double_on_bump: true,
    }))
    expect(scores).toEqual({ p1: -144, p2: 0, p3: 48, p4: 48, p5: 48 })
  })

  it('going alone is unchanged', () => {
    expect(computeScores(baseState(trickless(), { goingAlone: true, partner: null })))
      .toEqual({ p1: -12, p2: 3, p3: 3, p4: 3, p5: 3 })
  })

  it('partner still pays when the partner took a trick', () => {
    const tricks = trickless()
    tricks[0] = makeTrick('p2', [])
    expect(computeScores(baseState(tricks)))
      .toEqual({ p1: -4, p2: -2, p3: 2, p4: 2, p5: 2 })
  })
})
```

- [ ] **Step 2: Run and confirm the first two fail**

Run: `npx vitest run shared/gameEngine.test.js`
Expected: the first two FAIL with the picker at -6 and -96. The last two pass already: they guard behavior that must not change.

- [ ] **Step 3: Implement**

In the losing, not-alone branch of `computeScores`: when there is a partner and `pickerTeamTricks === 0`, the picker scores `-opponents.length * multiplier` and the partner scores 0. Opponent scores do not change.

- [ ] **Step 4: Update `docs/RULES.md`**

Under "Picker loses", qualify the existing partner line and add one below it:

> - With partner, picker team took at least one trick: picker loses 2 points, partner loses 1 point; each opponent gains 1 point (all × multiplier).
> - With partner, picker team took no tricks: only the picker pays. Picker loses 3 points, partner loses nothing; each opponent gains 1 point (all × multiplier, which includes the ×3 for Schwarz).

- [ ] **Step 5: Run and confirm everything passes**

Run: `npm test`
Expected: PASS

- [ ] **Step 6: Commit**

`fix: only the picker pays when the picker team takes no tricks (#44)`

PR body includes `Closes #44`.

---

## Success criteria

- A bot picker and a human picker can both finish the example hand in #226.
- The under card still cannot be played early.
- A trickless ×3 loss with a partner scores picker -9, partner 0, each opponent +3.
- `docs/RULES.md` describes both rules.
- `npm test` and CI pass on both PRs.
