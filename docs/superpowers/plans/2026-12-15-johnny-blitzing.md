# Johnny Blitzing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a game option, off by default, that lets a player dealt 3 or more Jacks blitz for x2, choosing between blitzes when they also hold a Queen pair.

**Architecture:** Johnny is a third blitz type in the existing flow. `dealHand` finds eligible players, `blitz` takes the declared type, and the type is stored with the action for replay. Bot inference replaces its hardcoded Queen lookup with one rule: "dealt at least N of this set".

**Tech Stack:** JavaScript ES modules, React 18, Cloudflare Pages Functions, D1, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-johnny-blitzing-design.md`

## Global Constraints

- Setting key `johnny_blitz`, boolean, default `false`. A missing key means off. No migration.
- Blitz types are exactly `'black'`, `'red'`, `'johnny'`.
- Copy: button "Johnny Blitz?", badge "Johnny Blitz", log "Johnny Blitzed!", option label "Johnny Blitzing".
- Payout stays a single x2. Do not change `computeScores`.
- The Queen rule stays as is: at most one Queen entry per player, black checked first.
- Bot threshold stays at 7 or more schwanzer points.
- A setting change applies from the next deal.
- No em dashes in new text. No nested ternaries, and avoid ternaries where practical.
- Run commands from the worktree root. Never commit to `main`.

## Review Focus

1. A game created before this feature has no `johnny_blitz` key: it reads as `false` and Johnny is never offered. (Task 3)
2. The admin turns the option on mid-hand: the current hand is unchanged and the next deal uses it. (Task 3)
3. A hand recorded before this change has a `blitz` action with a null payload: it still replays. (Task 2)
4. A client sends a type the player does not hold, or a non-string: the request fails with a 400 and nothing is saved. (Task 2)
5. The blitzer plays one of their own Jacks: bots must not conclude they hold the other three. (Task 4)

## File Structure

| File | Change |
|---|---|
| `shared/gameEngine.js` | `detectBlitzes`, `dealHand` option, `blitz` type |
| `shared/actionReplay.js` | Pass the recorded type to `blitz` |
| `functions/api/games/[id]/action.js` | Accept and record the type |
| `functions/api/_botHelpers.js` | Bot records the type; next deal uses the option |
| `functions/api/_startGame.js` | First deal uses the option |
| `functions/api/games/index.js`, `[id]/index.js`, `[id]/settings.js` | Create, read, and update the option |
| `shared/settingsSummary.js` | Summary text |
| `shared/botInference.js` | Counting rule |
| `shared/botSuggestion.js` | Suggestion names the blitz type |
| `frontend/src/components/ActionPanel.jsx`, `PlayerSeat.jsx`, `GameOptionsPanel.jsx` | Buttons, badge, option |
| `frontend/src/pages/LobbyPage.jsx`, `GamePage.jsx`, `frontend/src/index.css` | Option wiring, badge style |
| `frontend/src/pages/DetailedReplayPage.jsx` | Name the declared blitz in the replay |
| `tests/functions/helpers.js` | Let a test game start with chosen settings |
| `docs/RULES.md`, `docs/BOTS.md` | Rules and bot strategy |

---

### Task 1: Eligibility at deal time

**Files:**
- Modify: `shared/gameEngine.js:82-145`
- Test: `shared/gameEngine.test.js`

**Interfaces:**
- Produces: `detectBlitzes(playerIds, hands, { johnnyBlitz = false } = {}) -> [{ userId, type }]`, exported. Per player, the Queen entry comes before the `johnny` entry.
- Produces: `dealHand(playerIds, dealerSeat, handNumber, doublerMultiplier, { johnnyBlitz = false } = {})`. The returned state includes `johnny_blitz: boolean`.

- [ ] **Step 1: Write the failing tests** in a new `describe('detectBlitzes')`, using hands built with the file's `c(rank, suit)` helper

| Test name | Hand for `p1` | Option | Expected entries |
|---|---|---|---|
| `offers johnny with exactly 3 jacks` | JC JS JH 9C 8C 7C | on | `[{ userId: 'p1', type: 'johnny' }]` |
| `offers johnny once with 4 jacks` | JC JS JH JD 8C 7C | on | `[{ userId: 'p1', type: 'johnny' }]` |
| `offers nothing with 2 jacks` | JC JS 10H 9C 8C 7C | on | `[]` |
| `offers nothing with 3 jacks when the option is off` | JC JS JH 9C 8C 7C | omitted | `[]` |
| `offers the queen blitz first, then johnny` | QC QS JC JS JH 7C | on | `black`, then `johnny` |
| `offers one queen blitz for all 4 queens` | QC QS QH QD 8C 7C | on | `[{ userId: 'p1', type: 'black' }]` |

Also add, in the existing `dealHand` tests:

```js
it('computes blitz eligibility with the johnny option', () => {
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5']
  let johnnySeen = false
  for (let i = 0; i < 1000; i++) {
    const state = dealHand(ids, 0, 1, 1, { johnnyBlitz: true })
    expect(state.johnny_blitz).toBe(true)
    expect(state.potentialBlitzes).toEqual(detectBlitzes(ids, state.hands, { johnnyBlitz: true }))
    if (state.potentialBlitzes.some(b => b.type === 'johnny')) johnnySeen = true
  }
  expect(johnnySeen).toBe(true)
  expect(dealHand(ids, 0, 1, 1).johnny_blitz).toBe(false)
})
```

- [ ] **Step 2: Verify failure.** Run `npx vitest run shared/gameEngine.test.js`. Expected: FAIL, `detectBlitzes is not a function`.
- [ ] **Step 3: Implement.** Move the existing Queen detection into `detectBlitzes` and add the Jack count. Only the dealt 6 cards count, not the blind. Update the type comments on `potentialBlitzes` and `blitzes`.
- [ ] **Step 4: Verify pass.** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: detect Johnny Blitz eligibility at deal time`

### Task 2: Declare, record, and replay a blitz type

**Files:**
- Modify: `shared/gameEngine.js:164-184`, `shared/actionReplay.js:28`, `functions/api/games/[id]/action.js:149-152`, `functions/api/_botHelpers.js:281-284`, `docs/RULES.md:34-36`
- Test: `shared/gameEngine.test.js`, `shared/actionReplay.test.js`, `tests/functions/gameWrites.test.js`

**Interfaces:**
- Consumes: `potentialBlitzes` entries from Task 1.
- Produces: `blitz(state, userId, type)`. When `type` is `undefined` or `null`, the player's first entry is used.
- Produces: action `{ type: 'blitz', payload: { type } }`. The `hand_actions` payload is always `{ "type": "<declared type>" }`, including when the client sent none.
- Produces: `applyBotDecision` returns `payload: { type }` for a blitz, using the bot's first entry.

- [ ] **Step 1: Write the failing engine tests** in `describe('blitz')`, with a picking state whose first picker has both `black` and `johnny` entries
  - `declares the requested type`: `blitz(state, id, 'johnny').blitzes` equals `[{ userId: id, type: 'johnny' }]`, the phase is `'burying'`, and the last log line contains `Johnny Blitzed!`. Blitzing again from that state with `'black'` throws, so a player can never declare both.
  - `uses the first entry when no type is given`: both `undefined` and `null` give `black`.
  - `rejects a type the player does not hold`: `'red'`, `'purple'`, and `7` each throw `/Cannot blitz/`.
  - `does not reveal the undeclared blitz`: after declaring `johnny`, another player's `getPlayerView` has `potentialBlitzes` equal to `[]` and only `johnny` in `blitzes`.
  - `johnny pays a single x2`: reuse the existing `applies every multiplier to the picker` setup with `type: 'johnny'` and expect the same scores.
- [ ] **Step 2: Write the failing replay tests** in `actionReplay.test.js`. Deal, then set `potentialBlitzes` for the first picker to `black` and `johnny`.
  - `replays the declared blitz type`: payload `{"type":"johnny"}` gives `blitzes[0].type === 'johnny'`.
  - `replays a blitz recorded without a type`: `payload_json: null` gives `'black'`.
- [ ] **Step 3: Write the failing API tests** in `gameWrites.test.js`. Seed a game with `seedHumanGame`, then overwrite its `state_json` with a hand dealt using `dealerSeat` 4, so the human in seat 0 picks first. Set that human's `potentialBlitzes` to both entries.
  - `records the declared blitz type`: POST `{ type: 'blitz', payload: { type: 'johnny' } }` returns 200, and the stored payload is `{ type: 'johnny' }`.
  - `records the type when the client sends none`: no payload stores `{ type: 'black' }`.
  - `rejects a blitz type the player does not hold`: `red` returns 400, with no new `hand_actions` row and an unchanged state version.
  - `a bot records the type it declares`: call `applyBotDecision` for a bot with 7 or more schwanzer points. With `black` and `johnny` entries it returns `actionType: 'blitz'` and `payload: { type: 'black' }`. With only a `johnny` entry the payload is `{ type: 'johnny' }`.
- [ ] **Step 4: Verify failure.** Run `npx vitest run shared/gameEngine.test.js shared/actionReplay.test.js tests/functions/gameWrites.test.js`. Expected: the new tests for declared types, rejection, and stored payloads FAIL. `uses the first entry when no type is given`, `replays a blitz recorded without a type`, and `johnny pays a single x2` already pass. They guard existing behavior.
- [ ] **Step 5: Implement.** Replace the engine error with `'Cannot blitz: you do not hold the cards for that blitz.'` and the log ternary with a type-to-label lookup. In `action.js`, take the type to record from the new state's last `blitzes` entry.
- [ ] **Step 6: Update `docs/RULES.md`.** Under Blitzing, add: the Johnny Blitz rule (3 or more Jacks in the dealt hand), that it is a game option that is off by default, that a player who qualifies for both chooses one, and that the payout is a single x2.
- [ ] **Step 7: Verify pass.** Run the Step 4 command. Expected: PASS.
- [ ] **Step 8: Commit** `feat: let players declare a blitz type`

### Task 3: The game option, server side

**Files:**
- Modify: `functions/api/games/index.js:86-99`, `functions/api/games/[id]/index.js:23-28`, `functions/api/games/[id]/settings.js:21-67`, `functions/api/_startGame.js:29`, `functions/api/_botHelpers.js:101-109`, `shared/settingsSummary.js`
- Modify (test helper): `tests/functions/helpers.js:99-105`, so `seedHumanGame` accepts `settings`, an object merged over its default settings
- Test: `tests/functions/johnnyBlitz.test.js` (create), `shared/settingsSummary.test.js`

**Interfaces:**
- Consumes: the `dealHand` option from Task 1.
- Produces: `settings.johnny_blitz`, always a boolean in API responses.
- Produces: summary text ending in ` · Johnny Blitzing: on` or ` · Johnny Blitzing: off`.

- [ ] **Step 1: Write the failing tests** using `createTestDb`, `seedHumanGame`, `callHandler`, `getGame`, and `readState` from `tests/functions/helpers.js`
  - `create stores johnny_blitz and defaults it to false`: create with `true`, with the key omitted, and with `'yes'`. Stored values are `true`, `false`, `false`.
  - `a game without the key reads as off`: a game from `seedHumanGame` returns `settings.johnny_blitz === false`, and its state has `johnny_blitz === false`.
  - `the first deal uses the option`: call `seedHumanGame(DB, { settings: { johnny_blitz: true } })`. The dealt state has `johnny_blitz === true`.
  - `a change applies from the next deal`: PATCH `{ johnny_blitz: true }` mid-hand. The current state still has `false`. Call `dealNextHand` directly with that state, and the returned state has `true`.
  - `rejects a non-boolean`: PATCH `{ johnny_blitz: 1 }` returns 400 with `johnny_blitz must be a boolean.`
  - `changing another setting leaves it off`: PATCH `{ reveal_partner: true }` returns `johnny_blitz === false`.
  - In `settingsSummary.test.js`, add the Johnny suffix to the exact-string expectations and cover on, off, and a missing key (off).
- [ ] **Step 2: Verify failure.** Run `npx vitest run tests/functions/johnnyBlitz.test.js shared/settingsSummary.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement**, following `double_on_bump` in each file. Pass `{ johnnyBlitz: !!settings.johnny_blitz }` to both `dealHand` calls. In `dealNextHand`, move the settings read above the `dealHand` call.
- [ ] **Step 4: Verify pass.** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the johnny_blitz game option`

### Task 4: Bot inference and suggestions

**Files:**
- Modify: `shared/botInference.js:9-36`, `shared/botSuggestion.js:10-14`, `docs/BOTS.md:22,59-61,302-303`
- Test: `shared/botInference.test.js`, `shared/botSuggestion.test.js`

**Interfaces:**
- Consumes: `blitzes` entries of type `johnny`.
- Produces: `knownCardLocations(view, resolvedPartner)`, signature unchanged.
- Produces: suggestion label `blitz:black`, `blitz:red`, or `blitz:johnny`, replacing `blitz`.

**The counting rule:** each blitz type maps to `{ cards, count }`: the 2 black Queens and 2, the 2 red Queens and 2, the 4 Jacks and 3. For a blitz by player B:
1. Start with the type's `cards`.
2. Remove each card visible in the hand of anyone other than B.
3. Remove each non-hidden card played by anyone other than B, in `tricks` or `currentTrick`.
4. If exactly `count` cards remain, add them as B's known cards. Otherwise add nothing.

A card played by B is never removed, because B may have been dealt it. Fields missing from `view` count as empty.

- [ ] **Step 1: Compare `docs/BOTS.md` blitz and inference sections with the code.** The only known gap is line 22, fixed in Step 6. If there is any other mismatch, stop and report it.
- [ ] **Step 2: Write the failing inference tests** in `describe('knownCardLocations')`, with `p1` as the Johnny blitzer. Expected values are `p1`'s known card ids, compared without regard to order. "No entry" means `result.has('p1')` is `false`.

| Test name | Situation | Expected |
|---|---|---|
| `johnny alone reveals no specific jacks` | No Jack visible | no entry |
| `johnny resolves when the viewer holds the fourth jack` | JD in `p2`'s visible hand | JC, JS, JH |
| `johnny resolves when another player plays a jack` | JD played by `p3` in `tricks`; repeat with `currentTrick` | JC, JS, JH |
| `a jack played by the blitzer proves nothing` | JD played by `p1` | no entry |
| `johnny stays resolved after the blitzer plays a known jack` | JD played by `p3`, then JC by `p1` | JC, JS, JH |
| `hidden plays prove nothing` | A hidden card played by `p3` | no entry |

Also add to `isGuaranteedWinner`: the partner holds JD and QD, and the picker Johnny Blitzed. With QC, QS, and QH already played, JD is a guaranteed winner for the partner. Without the blitz it is not.

- [ ] **Step 3: Write the failing suggestion tests.** A view with 7 or more schwanzer points and one `johnny` entry gives `blitz:johnny`. With `black` and `johnny` entries it gives `blitz:black`. With exactly 3 Jacks and no other trump (6 points) the label does not start with `blitz`. Update the existing allowed-label assertion to the new labels.
- [ ] **Step 4: Verify failure.** Run `npx vitest run shared/botInference.test.js shared/botSuggestion.test.js`. Expected: the tests that resolve Jacks and the new labels FAIL. The three "no entry" tests already pass. They guard against false conclusions.
- [ ] **Step 5: Implement.** Every existing Queen blitz test must pass unmodified.
- [ ] **Step 6: Update `docs/BOTS.md`** in its condition-first bullet format:
  - Line 22: pick suggestions and bot decisions check for a blitz first, then use `decidePick`.
  - Blitz Decision: it applies only when the bot is able to blitz. With both available, the bot declares the Queen blitz, because that tells its partner exactly which two trump it holds. Below 7 points, the normal pick rule applies.
  - Inference rows: describe the counting rule, and state that only the blitzer's partner uses the result.
- [ ] **Step 7: Verify pass.** Run the Step 4 command. Expected: PASS.
- [ ] **Step 8: Commit** `feat: infer blitz cards by counting`

### Task 5: Frontend

**Files:**
- Modify: `frontend/src/components/ActionPanel.jsx:81-92`, `frontend/src/components/PlayerSeat.jsx:46-47`, `frontend/src/components/GameOptionsPanel.jsx`, `frontend/src/pages/LobbyPage.jsx:13,75-79,200-203`, `frontend/src/pages/GamePage.jsx:64,100,267,383`, `frontend/src/pages/DetailedReplayPage.jsx:175-189`, `frontend/src/index.css:195-196`
- Test: `frontend/src/components/ActionPanel.test.jsx` (create), `frontend/src/components/GameOptionsPanel.test.jsx` (create), `frontend/src/components/PlayerSeat.test.jsx`, `frontend/src/pages/DetailedReplayPage.test.jsx` (create), `frontend/src/pages/GamePage.test.jsx`, `frontend/src/pages/LobbyPage.test.jsx`

**Interfaces:**
- Consumes: `potentialBlitzes`, the `blitz:<type>` labels from Task 4, the blitz payload from Task 2, and `settings.johnny_blitz` from Task 3.

- [ ] **Step 1: Write the failing tests**
  - ActionPanel, `shows a button per available blitz`: with `black` and `johnny` entries, "Black Blitz?" and "Johnny Blitz?" appear and "Red Blitz?" does not.
  - ActionPanel, `sends the chosen type`: clicking "Johnny Blitz?" calls `onAction('blitz', { type: 'johnny' })`.
  - ActionPanel, `highlights only the suggested blitz`: `suggestedAction="blitz:black"` puts `btn-suggested` on the black button only.
  - PlayerSeat: `isPicker` with `blitzType="johnny"` shows "Johnny Blitz".
  - GameOptionsPanel, `create mode reports johnny_blitz`: the checkbox starts unchecked, and checking it calls `onChange` with all four settings and `johnny_blitz: true`.
  - GameOptionsPanel, `update mode sends only the changed setting`: Done calls `api.games.updateSettings(gameId, { johnny_blitz: true, log_change: true })`.
  - GameOptionsPanel, `read-only mode shows the setting`: `role="player"` with `double_on_bump: true` and `johnny_blitz: false` shows "Johnny Blitzing" with the only "Off".
  - GamePage, `shows the johnny setting from the game`: with `settings.johnny_blitz: true`, the settings summary contains "Johnny Blitzing: on".
  - LobbyPage, `lobby summary shows Johnny when selected`: checking the option adds " · Johnny" to the create-game summary, and creating the game sends `johnny_blitz: true`.
  - DetailedReplayPage, `names the declared blitz`: export `describePlay`. A blitz by sam gives "sam Black Blitzed", "sam Red Blitzed", or "sam Johnny Blitzed" from the payload type. A null payload gives "sam blitzed".
  - If jsdom lacks `showModal` or `close` on `HTMLDialogElement`, stub them in the test file.
- [ ] **Step 2: Verify failure.** Run `npm test -w frontend`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Follow `double_on_bump` for the option, with default `false` everywhere. Every `onChange` call in create mode must include all four settings. Give `.badge-blitz-johnny` a pink background (`#be185d`) with white text. Blue would blend in with the picker badge, which always appears beside it. The lobby summary adds ` · Johnny` when the option is on.
- [ ] **Step 4: Verify pass.** Run `npm test -w frontend`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add Johnny Blitz controls to the UI`

### Task 6: Whole-feature check

- [ ] **Step 1:** Run `npm test`. Expected: every engine, API, and frontend test passes.
- [ ] **Step 2:** Run `npm run build`. Expected: the build succeeds.
- [ ] **Step 3:** In the running app, create a game with the option on. Confirm that it appears in the lobby summary, the in-game options, and the settings line. Edit the local game's `state_json` so seat-bottom holds QC, QS, and 3 Jacks with both entries on its turn to pick. Confirm that both buttons appear, and that Johnny Blitz shows the right log line and badge.
- [ ] **Step 4:** Re-read the spec's success criteria and confirm that each is covered by a passing test or by Step 3.
