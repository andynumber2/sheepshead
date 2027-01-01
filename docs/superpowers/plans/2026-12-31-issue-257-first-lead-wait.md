# Bots Wait Before the First Lead: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A bot does not lead the first card while a person who has not had a turn may still be reading the summary, and everyone sees how long is left.

**Architecture:** The server stores when the wait started, who has reached the table, and when someone cracked, and one pure function turns that into the time left. It refuses a bot's early lead. The browser reports that its player can see the table, asks for the bot's lead when the time is up, and counts down.

**Tech Stack:** Cloudflare Pages Functions, D1 (SQLite), React 18, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-issue-257-first-lead-wait-design.md`

## Global Constraints

- Waits: 10,000 ms at the table, 30,000 ms for someone who has not reached it. A bot's usual card delay stays 700 ms.
- A person's own lead is never delayed or refused because of this wait.
- Nothing in the response, the countdown, or an error may hint at the partner, or say who has reached the table.
- New text on screen is exactly: `Kim leads in 8 seconds` / `Kim leads in 1 second`, and `8 seconds left` / `1 second left`. All of it lives in `frontend/src/lib/wording.js`. No other wording changes.
- No database migration. `hand_actions` gets no new row type.
- The game GET still runs at most 7 statements. Do not loosen `tests/functions/getQueryCount.test.js`.
- `docs/RULES.md` and `frontend/src/rules/rulesText.js` do not change.
- No person's name in code, comments, or commit messages (sample data is fine). No em dashes. No nested ternaries, and as few ternaries as possible.
- Commit steps apply only with subagent-driven execution. Otherwise leave the work uncommitted until told to commit.

## Decisions this plan makes

- **The response sends milliseconds, not whole seconds.** Each poll gives a new value, and rounding it on the server would make the countdown wobble by a second.
- **Old pages:** a page opened before the release never reports, so its player counts as still reading, for 30 seconds. A reload fixes that.
- **Changed after the build:** the status line says `Emma cracked. Kim leads in 8 seconds`. `Stakes are now ×2` is gone from the crack and recrack lines, because the top corner shows the stakes. Names over 12 characters are shortened in a line that reports a crack, as in the crack question. Two such names fit on a 360 px wide phone. The tests below still show the old text.
- **A player whose seat a bot is playing** keeps the line `A bot is playing for you`, without a countdown.
- **A hand in progress at release** has no stored start, so it has no wait. If someone cracks, leaves, is replaced, or takes a seat back before the first card of that hand, the wait starts then. That is harmless, and not worth a special case.

## Review Focus

1. Two people reach the table at the same moment, or one arrives while another cracks: both are recorded (Task 2).
2. The "at the table" message is lost: the page sends it again, and asks for no bot lead before it got through (Task 3).
3. The page is in a hidden tab when the hand is dealt: nothing is reported until the player looks at it (Task 3).
4. A player reloads the page during the wait: the 10 seconds do not start over (Task 2).
5. A page is so slow that the time ran out before it reports: the player still gets 10 seconds if no card has been led (Tasks 1 and 3).

## Files

| File | Responsibility |
|---|---|
| `functions/api/_firstLead.js` (new) | The rule: what is stored, and how long is left |
| `frontend/src/game/useFirstLead.js` (new) | Reports "at the table" and keeps the end time |
| `frontend/src/game/useSecondsLeft.js` (new) | Counts an end time down in whole seconds |
| `docs/TABLE.md` (new) | How the app runs a table |

---

### Task 1: The rule

**Files:**
- Create: `functions/api/_firstLead.js`
- Test: `tests/functions/firstLeadRule.test.js`

**Interfaces:**
- Consumes: `isPlayingHuman(seat)`, `isBotDriven(seat)` from `functions/api/_seats.js`; `currentPlayer(state)` from `shared/gameEngine.js`.
- Produces:
  - `TABLE_WAIT_MS = 10000`, `SUMMARY_WAIT_MS = 30000`
  - State field `state.firstLead`: `{ since?: number, seen?: { [userId: string]: number }, crackedAt?: number }`, all in epoch ms
  - `noteWaitStart(state, now) -> state` (keeps an existing `since`)
  - `noteAtTable(state, userId, now) -> state` (keeps an existing entry)
  - `noteCrack(state, now) -> state`
  - `firstLeadWait(state, seats, now, isTestMode) -> { msLeft: number, unseen: string[] } | null`
  - `firstLeadView(state, seats, userId, now, isTestMode) -> { msLeft: number, waitsForYou: boolean } | null`

  The `note` functions return a new state and never change the one they get. `seats` are rows with `user_id` (number or string), `is_bot`, `bot_type`, and `stand_in`, so both `loadSeats` and the GET's player rows fit.

- [ ] **Step 1: Write the failing tests.** Build states by hand: `phase: 'playing'`, `pickOrder: ['3','4','5','1','2']`, `currentLeader: '3'`, `tricks: []`, `currentTrick: []`, `crackState: null`. Seats 1 and 2 are people, 3 to 5 are bots. `T` is the start of the wait.

  One test per row, asserting `firstLeadWait(...)` at the times given:

| Test name | Set up | Assertions |
|---|---|---|
| both seen, 0 and 12 s | picker 3, `seen {1: T, 2: T+12000}` | at T+12000 `msLeft` 10000; at T+22000 0 |
| a late arrival gets the full 10 s | `seen {1: T, 2: T+29000}` | at T+30000 `msLeft` 9000; at T+39000 0 |
| one never arrives | `seen {1: T}` | at T+20000 `{ msLeft: 10000, unseen: ['2'] }`; at T+30000 `msLeft` 0, `unseen` still `['2']` |
| only people without a turn count | picker 2, `pickIndex` at 2, one person before them passed: `pickOrder ['3','1','2','4','5']` | `null` |
| one has passed, the other is at the table | `pickOrder ['3','1','4','5','2']`, picker 4, `seen {2: T}` | at T `msLeft` 10000 |
| alone with bots, 2 minutes | seat 2 a bot, `seen {1: T+120000}` | at T+119000 (no `seen` yet) 0; at T+120000 10000 |
| a crack at second 8 | `seen {1: T, 2: T}`, `crackState 'cracked'`, `crackerId '1'`, `crackedAt T+8000` | at T+8000 10000; at T+18000 0 |
| a crack does not shorten the summary time | `seen {1: T}`, cracked by 1 at T+2000 | at T+12000 `{ msLeft: 18000, unseen: ['2'] }` |
| a crack when nobody is left without a turn | person 2 passed, person 1 cracked at T+5000 and has `stand_in: 'left'` | at T+5000 `{ msLeft: 10000, unseen: [] }` |
| cracked, no other person playing | seat 2 a bot | `null` |
| no wait | each of: `isLeaster: true`; `crackState: 'recracked'`; `isTestMode` true; no `firstLead`; `firstLead` without `since`; `currentLeader` a person; a card in `currentTrick`; one entry in `tricks`; `phase: 'picking'` | `null` each |
| someone who left is not waited for | seat 2 with `stand_in: 'replaced'`, `seen {1: T}` | at T `{ msLeft: 10000, unseen: [] }` |
| a stand-in leads | seat 3 a person with `stand_in: 'left'` as leader | not `null` |

  And for the rest:

```js
test('the first report counts, and the state given is not changed', () => {
  const before = { firstLead: { since: T } }
  const once = noteAtTable(before, '1', T + 1000)
  expect(noteAtTable(once, '1', T + 9000).firstLead.seen).toEqual({ 1: T + 1000 })
  expect(before).toEqual({ firstLead: { since: T } })
})
test('the wait starts once, also after a crack was noted', () => {
  const cracked = noteCrack({}, T)
  expect(noteWaitStart(noteWaitStart(cracked, T + 5), T + 9).firstLead).toEqual({ crackedAt: T, since: T + 5 })
})
test('a view shows the time and only the viewer\'s own part', () => {
  // seen {1: T}; seats 1 and 2 are people
  expect(firstLeadView(state, seats, '2', T, false)).toEqual({ msLeft: 30000, waitsForYou: true })
  for (const id of ['1', '3', '99']) expect(firstLeadView(state, seats, id, T, false)).toEqual({ msLeft: 30000, waitsForYou: false })
})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/functions/firstLeadRule.test.js`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement `functions/api/_firstLead.js`.** The order of the checks decides the result:
  1. Return `null` for every row of "no wait" above.
  2. Cracked: return `null` if no person other than the cracker is playing.
  3. The people waited for are the playing people who are not the picker, not in `pickOrder.slice(0, pickIndex)`, and not the cracker. Each has an end: `seen + TABLE_WAIT_MS`, or `since + SUMMARY_WAIT_MS` without a `seen`.
  4. Cracked, and `crackedAt` is stored: add the end `crackedAt + TABLE_WAIT_MS`.
  5. No ends: `null`. Otherwise `msLeft` is the latest end minus `now`, never below 0.

  The comment at the top says what the wait is for, and that the partner is waited for and the crack time applies whoever is playing, because anything else would point to the partner.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: work out how long a bot waits before the first lead (#257)`

---

### Task 2: The server keeps the clock

**Files:**
- Modify: `functions/api/_botHelpers.js:204-235` (`processBotTurns`)
- Modify: `functions/api/games/[id]/action.js` (`TURN_BASED`, `crack`, `bot_play`, new `at_table`, `skipsBots`)
- Modify: `functions/api/games/[id]/index.js` (the state view)
- Modify: `tests/functions/helpers.js` (`driveUntil`, new `skipFirstLeadWait`)
- Test: `tests/functions/firstLead.test.js`

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces:
  - Action `{ type: 'at_table', payload: { hand_number: number } }`. Answers `{ ok: true }`, also when it changes nothing.
  - `bot_play` during the wait answers status 400, `{ error: 'It is too early for the first card.' }`. No screen shows this text.
  - GET: `state.firstLead` is `{ msLeft, waitsForYou }` or `null`, in every game with a state.

- [ ] **Step 1: Write the test helpers.** In `helpers.js`, `skipFirstLeadWait(DB, gameId)` removes `$.firstLead` from `state_json` with `json_remove`, leaving `version` alone. `driveUntil` calls it before a `bot_play` when no card of the hand has been played. In the new test file:
  - `seedFirstLead({ humans = 2, edit = s => s })`: `seedHumanGame`, then stores a hand built with the engine: `dealHand(ids, 1, 1, 1, {})`, picked by the first player in `pickOrder` (a bot, seat 2), buried and called with `applyBotDecision`, `firstLead: { since: Date.now() }`. The `partner` is set to a bot, so both people may crack. `edit` may change the state before it is stored. A test game gets `is_test_mode` in `games.settings_json` after seeding, and its first person becomes a site admin.
  - `passTime(gameId, ms)`: subtracts `ms` from every time in the stored `firstLead`. No fake clock, like `misdeal.test.js`.

- [ ] **Step 2: Write the failing tests**

| Test name | Assertions |
|---|---|
| a bot's lead is refused during the wait | `bot_play` gives 400 with the text above; state and version unchanged |
| the bot leads once the time is up | both send `at_table`, `passTime(10001)`, `bot_play` gives 200, `currentTrick` has 1 card |
| someone who never arrives is waited for 30 s | one `at_table`; refused after `passTime(29000)`, accepted after 1,001 more |
| arriving after the time ran out still gives 10 s | 1 person, `passTime(120000)`, `at_table`, `bot_play` gives 400 |
| a repeated message changes nothing | `at_table`, `passTime(5000)`, `at_table`: stored `seen` and version the same as before the second |
| a message for another hand changes nothing | `hand_number` 99 gives 200, version unchanged |
| a message when nobody waits for this player changes nothing | `currentLeader` is a person, so there is no wait: 200, version unchanged |
| a message without a hand number changes nothing | `payload` left out: 200, version unchanged |
| a message leaves no trace in the hand | the `hand_actions` count does not change |
| two people arriving at once are both recorded | `pauseAfterStateRead` holds the first `at_table` while the second is saved; after release both are in `seen` |
| a crack while someone arrives keeps both | the same with a `crack` in between: `crackState` is `'cracked'` and `seen` holds the late one |
| a crack gives 10 more seconds | `passTime(9000)` after both arrived, `crack`, GET `msLeft` is above 9,000, `bot_play` gives 400 |
| a person leads at once | `currentLeader` is person 1, person 2 has not arrived: `play_card` gives 200. The same right after person 2 cracks |
| someone who leaves is no longer waited for | person 1 arrived, `passTime(10001)`, person 2 sends `leave_now`, `bot_play` gives 200 |
| the wait starts when a person leaves on their own lead | `currentLeader` is person 2 and `firstLead` is absent; after their `leave_now`, `since` is set and `bot_play` gives 400 |
| the first hand of a game has the wait | `rigDeals` with seat 1 holding `QC QS QH QD JC JS` (rotate `PLAIN_DEAL.hands`), `seedHumanGame({ humans: 1 })`: `since` is set, GET gives `{ waitsForYou: true }` and `msLeft` above 29,000 |
| a resumed game has the wait | the same idea after a pause, filled again as in `lifecycle.test.js` ("filling a paused game deals the next hand"), with the queens at the seat after the new dealer |
| a test game has no wait | GET `firstLead` is `null`, `bot_play` gives 200 |
| the response hides the details | person 1 has arrived, person 2 not: in the two GETs `waitsForYou` is false and true, `msLeft` is at most 1,000 apart (each GET reads the clock), the keys of `firstLead` are exactly `msLeft` and `waitsForYou`, and the text of the response holds neither `since`, `seen`, nor `crackedAt` |

- [ ] **Step 3: Run them.** `npx vitest run tests/functions/firstLead.test.js`. Expected: FAIL.
- [ ] **Step 4: Implement**
  - `processBotTurns`: where it stops before the first lead, `current = noteWaitStart(current, Date.now())` before the `break`. Replace the two comments about a "5s crack window" with one that points to `_firstLead.js`.
  - `action.js`: `crack` also applies `noteCrack`. `bot_play` refuses when `firstLeadWait(...)` has `msLeft > 0`, using the seats it already loads. `at_table` does nothing unless `hand_number` matches and the caller is in `unseen`; otherwise `noteAtTable`. Add `at_table` to `TURN_BASED` (a retry is dropped once the turn moved on) and to `skipsBots`, and correct the comment on `TURN_BASED`.
  - `index.js`: replace `firstLead` in the view, for a test-game admin too, with `firstLeadView(...)` worked out from the rows already loaded. No new query.
- [ ] **Step 5: Run all server tests.** `npx vitest run`. Expected: PASS, including `getQueryCount.test.js` unchanged. If a test outside the new file fails because its bot now waits, use `skipFirstLeadWait` there; never shorten the wait.
- [ ] **Step 6: Commit** `feat: refuse a bot's first lead until everyone had time to crack (#257)`

---

### Task 3: The browser reports and waits

**Files:**
- Create: `frontend/src/game/useFirstLead.js`
- Modify: `frontend/src/game/useTableFlow.js` (one more returned value)
- Modify: `frontend/src/game/useGameControl.js:12` and the bot card trigger
- Modify: `e2e/support/fakeGame.js`, `e2e/support/mockApi.js`, `e2e/flow.spec.js`
- Test: `frontend/src/game/useFirstLead.test.jsx`, `frontend/src/game/useTableFlow.test.jsx`, `frontend/src/pages/GameScreen.test.jsx`

**Interfaces:**
- Consumes: GET `state.firstLead`, and the actions `at_table` and `bot_play` from Task 2.
- Produces:
  - `useTableFlow` also returns `caughtUp: boolean`: not `paused`, every ended hand in `game.last_hand_number` is settled, and the hand drawn is the live one.
  - `useFirstLead({ gameId, game, caughtUp, refresh }) -> { handNumber: number | null, endsAt: number | null, waitsForYou: boolean }`
  - `useGameControl` also returns `lead`, the value above.
  - `FakeGame` has `firstLead` (default `null`), copied into `response().state.firstLead`. `atTable()` sets `waitsForYou` to false and lets `msLeft` run down from 10000, with a getter on a stored end time. A constant `msLeft` would move the end forward on every poll. Tests use the same getter for a time that runs down.

- [ ] **Step 1: Teach the fake server.** `FakeGame.firstLead` and `atTable()` as above; a new deal resets it to `null`. `mockApi.js` and the `open` helper of `GameScreen.test.jsx` answer `at_table` with `atTable()`.
- [ ] **Step 2: Write the failing tests**

  `useTableFlow.test.jsx`, `caughtUp` is:
  - true on the first look at a game, and with a hand in progress
  - false in the very render that first receives a hand's end (collect it in the hook callback, not after effects)
  - false while the final trick, the result, or a notice shows, and true after each is closed
  - false while the recap request fails, and true after it is given up

  `useFirstLead.test.jsx`, with a mocked `api.games.action`:
  - sends `('7', 'at_table', { hand_number: 2 })` once when `waitsForYou` and `caughtUp`, then calls `refresh`; later polls that still say `waitsForYou` send nothing
  - sends nothing when `caughtUp` is false, when `waitsForYou` is false, or while `document.hidden`; sends after the next poll once visible
  - a failed send is tried again on the next poll
  - a new hand is reported anew
  - `endsAt` is receipt plus `msLeft`; it follows a lower value, and a value more than 300 ms higher; a value 300 ms or less higher leaves it alone
  - `msLeft` 0 on every poll does not move an `endsAt` that has passed
  - `endsAt` is `null` without `firstLead`, and starts over with a new hand

  `GameScreen.test.jsx`, all with Kim (user 5) a bot who leads, and `game.firstLead` set, with `waitsForYou` false unless the row is about the message:

| Test name | Assertions |
|---|---|
| no message while the summary is open | finish a hand as the existing tests do; `sent('at_table')` is empty after 20 s, and has one entry after "Next hand" |
| no message while the summary fails to load | `getDigest` rejects twice, then works: none during the failures or while the result is open, one after it is closed |
| a bot leads when the time is up | `msLeft` 8000 running down: no `bot_play` after 7 s, one after 8.5 s |
| the time goes up | raised to 10 s after 5 s (between two polls): none at 9 s, one after 15.5 s |
| the time goes away | `firstLead` becomes `null` (a recrack): one `bot_play` within 3 s |
| no wait | `firstLead` `null` from the start: one `bot_play` after 0.8 s |
| a refused lead is asked for again | the first `bot_play` rejects: a second follows within 3 s |
| nothing is asked before the report got through | `at_table` rejects twice, `msLeft` 0: no `bot_play` until it worked, then the new 10 s apply |

- [ ] **Step 3: Run them.** `npm test -w frontend`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement**
  - `useFirstLead`: take each new `game` object once, during render, like the deadline in `MisdealTable.jsx`, so the bot timer never sees an old end time. End-time rule, with `JITTER_MS = 300` because a slow answer makes the time look a little longer:

```js
function nextEnd(endsAt, msLeft, now) {
  const next = now + msLeft
  if (endsAt === null) return next
  if (msLeft === 0) return Math.min(endsAt, now)
  if (next < endsAt || next - endsAt > JITTER_MS) return next
  return endsAt
}
```

  - Bot card trigger: remove `FIRST_LEAD_MS`. For the first card, return without a timer while `lead.waitsForYou`. Otherwise add `lead.endsAt` to the timer's key, and use `Math.max(BOT_CARD_MS, endsAt - now)`, or `BOT_CARD_MS` without an end time. Add `lead.endsAt` and `lead.waitsForYou` to the effect's dependencies.
  - `flow.spec.js`: raise the loop limit from 400 to 600. A hand can now take about 5 seconds longer, and by my estimate 400 rounds leave little room.
- [ ] **Step 5: Run.** `npm test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: tell the server when a player reaches the table, and lead when it allows (#257)`

---

### Task 4: Everyone sees the time left

**Files:**
- Create: `frontend/src/game/useSecondsLeft.js`
- Modify: `frontend/src/lib/wording.js`, `frontend/src/game/statusLine.js`, `frontend/src/ui/StatusLine.jsx`, `frontend/src/table/Decision.jsx`, `frontend/src/pages/game/ActiveGame.jsx`, `frontend/src/pages/game/MisdealTable.jsx`
- Modify: `e2e/support/states.js`, `e2e/play.spec.js` (`CHECKED`)
- Test: `statusLine.test.js`, `Decision.test.jsx`, `ui.test.jsx`, `GameScreen.test.jsx`

**Interfaces:**
- Consumes: `control.lead` from Task 3.
- Produces:
  - `useSecondsLeft(endsAt: number | null) -> number`: whole seconds, rounded up, 0 when `null` or passed. Ticks every 250 ms and re-renders only when the number changes.
  - `words.leadsIn(name, s)` and `words.secondsLeft(s)`, with the exact text from Global Constraints.
  - `statusFor({ ..., leadSeconds = 0 })` may also return `spoken: string`.
  - `StatusLine({ ..., spoken })`, `Decision({ ..., secondsLeft = 0 })`.

- [ ] **Step 1: Write the failing tests**

```js
// statusLine.test.js: `mayNotCrack` is a game where Kim leads and the viewer has passed
expect(status(mayNotCrack(), { leadSeconds: 8 })).toMatchObject({ text: 'Kim leads in 8 seconds', spoken: "Kim's turn", urgent: false })
expect(status(mayNotCrack(), { leadSeconds: 1 }).text).toBe('Kim leads in 1 second')
expect(status(mayNotCrack(), { leadSeconds: 0 }).text).toBe("Kim's turn")
```

  - After a crack by Emma: text `Emma cracked. Stakes are now ×2. Kim leads in 8 seconds`, spoken `Emma cracked. Stakes are now ×2. Kim's turn`.
  - In that line, names over 12 characters are shortened the way the crack question does it. Without a crack they stay whole.
  - A player who may crack still gets the question, with no `spoken`.
  - After the first card, `leadSeconds: 8` changes nothing.
  - `Decision`: `8 seconds left` shows with Crack and with Recrack; nothing shows at 0.
  - `StatusLine` with `spoken`: the visible text is inside `aria-hidden="true"`, and the accessible text is `spoken`. Without `spoken` the markup stays as it is.
  - `GameScreen`: with `msLeft` 8000 running down, the visible text (the `aria-hidden` part) says 8, then 5 three seconds later; after a poll that raises it, 10. A viewer with a Crack button sees `8 seconds left`. An old hand still on the table shows no countdown from the next one.

- [ ] **Step 2: Run them.** `npm test -w frontend`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement**
  - `ActiveGame` passes the seconds on only when `lead.handNumber` is the hand it draws.
  - `StatusLine` puts both texts inside its one styled `<span>`, with `spoken` in a `visually-hidden` one. The screen tests measure `.status > span`, so there must stay exactly one.
  - Share the name shortening in `statusLine.js` between the crack question and the new line.
  - `MisdealTable` uses `useSecondsLeft` instead of its own timer. Its tests pass unchanged.
- [ ] **Step 4: Run.** `npm test`. Expected: PASS.
- [ ] **Step 5: Add four screens to `states.js`**
  - `crack-countdown`: like `crack`, with `firstLead: { msLeft: 8000, waitsForYou: false }`
  - `lead-countdown`: dealer seat 3, user 5 a bot who passes, user 1 picks, buries 10S and KS, and calls clubs, `msLeft` 10000
  - `lead-countdown-long-names`: the same with `longNames`, merged with the bot patches. The longest line without a crack
  - `recrack-countdown-long-names`: the same with `longNames`, then user 2 cracks. This is the longest line, with the button above it

  Add `crack-countdown` to `CHECKED` in `play.spec.js`.
- [ ] **Step 6: Run the screen tests.** `npm run test:e2e:screens`. Expected: PASS at all eight sizes. Then look at the four new screens in `e2e/shots/360x600/` and `e2e/shots/1280x800/`. If the long line is still cut off, stop and ask: the wording is approved text, so it is not for the builder to shorten.
- [ ] **Step 7: Commit** `feat: show how long the table waits for the first lead (#257)`

---

### Task 5: Remove the workaround this replaces

**Files:**
- Modify: `frontend/src/game/decisions.js` (remove `awaitsCrackChance`), `frontend/src/game/useGameControl.js`, `frontend/src/hooks/useGameState.js`
- Test: `frontend/src/game/decisions.test.js`, `frontend/src/hooks/useGameState.test.js`, `frontend/src/pages/GameScreen.test.jsx`

**Interfaces:**
- Produces: `useGameState(gameId, fetchFn)`, with two arguments. `ABANDONED_AFTER_MS` is gone.

- [ ] **Step 1: Change the tests first.** Delete the `awaitsCrackChance` tests, the two `keepsNormalRate` tests with that argument of their `open` helper, and in `GameScreen.test.jsx` the test "does not slow down while another person picks and the viewer may still crack". Replace "a waiting game does not slow down" with:

```js
it('a waiting game slows down too', async () => {
  const { fetchGame } = await openSlow({ id: 1, status: 'waiting' })
  expect(await fetchesDuring(fetchGame, () => wait(30000))).toBe(3)
})
```

- [ ] **Step 2: Run.** `npm test -w frontend`. Expected: that test FAILS with 6.
- [ ] **Step 3: Remove the code,** the comments about it, and imports that are no longer used. A page then polls every 10 seconds after 3 quiet minutes, in a waiting game as well. It learns of a call well inside the 30 seconds.
- [ ] **Step 4: Check nothing is left.** `grep -rn "awaitsCrackChance\|keepsNormalRate\|ABANDONED_AFTER_MS\|FIRST_LEAD_MS" frontend/src functions e2e`. Expected: no output. `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor: drop the polling rule that protected cracking (#257)`

---

### Task 6: Document how the app runs a table

**Files:**
- Create: `docs/TABLE.md`
- Modify: `CLAUDE.md` (a section after "BOTS Sync")

- [ ] **Step 1: Write `docs/TABLE.md`.** It opens by saying what it covers: what the app does around the card rules (`docs/RULES.md`) and the bots' strategy (`docs/BOTS.md`), for anyone working on the app. One section for each group, in plain English. Each behavior gives what happens, why, its numbers, and the file that decides it:
  1. **The first lead:** who is waited for, 10 and 30 seconds, when there is no wait, what a crack does, why people are never held back, why it does not depend on the partner, the examples table from the design, and that every client has to send `at_table`, or the table waits the full 30 seconds for its player.
  2. **How bots move:** pick, bury, and call at once; 0.7 seconds per card; any seated player's open page asks for the card, so the fastest page sets the pace, and with every page on a summary nothing moves.
  3. **What a page holds back:** a finished trick for 1.7 seconds; a summary or notice until it is closed; the last card plays itself after 0.5 seconds.
  4. **Misdeal:** 10 seconds before anyone may deal again.
  5. **People who leave or stop:** replaceable when gone for 2 minutes, or after 60 seconds without acting on their turn; leaving after the hand, leaving now, and taking a seat back, with a link to the game endings design.
  6. **Polling and ending:** every 2 seconds in a game, 5 in a waiting room, 10 after 3 quiet minutes, never in a hidden tab; a game with no moves ends after 2 hours.
- [ ] **Step 2: Check every number and statement against the code,** not against the design, and correct the page where they differ.
- [ ] **Step 3: Add to `CLAUDE.md`:**

```markdown
## TABLE Sync
`docs/TABLE.md` describes how the app runs a table: waits, timers, who moves the bots, and what happens when a player leaves. **Whenever you change or add such behavior, also update `docs/TABLE.md` to match.** Card rules belong in `docs/RULES.md`, and bot strategy in `docs/BOTS.md`.
```

- [ ] **Step 4: Check** that neither file has an em dash in the new text, and that `git diff --stat` shows no change to `docs/RULES.md` or `rulesText.js`.
- [ ] **Step 5: Commit** `docs: describe how the app runs a table (#257)`

---

### Task 7: See it work

- [ ] **Step 1: Run everything.** `npm test`, then `npm run test:e2e`. Expected: PASS, including the full game against the real server.
- [ ] **Step 2: Play it with two people.** Run `npm run build`, start the throwaway server the full-game test uses (`node scripts/e2e-server.mjs`, port 8790, its own empty database), and drive two browser sessions with a temporary script that is not committed. Play until a bot leads a hand in which neither person has had a turn. Then check, with the times written down:
  - one closes the summary at once and the other after about 12 seconds: the bot leads about 10 seconds after the second
  - one never closes it: the bot leads about 30 seconds after the call
  - a crack during the countdown puts it back to 10 on both screens
  - a person who leads can play at once while the other reads
- [ ] **Step 3: Report.** State what was run and seen, and what was not. Whether 10 and 30 seconds feel right stays open until real play. Report the rules page check: nothing on it becomes wrong, and it needs no new entry.
