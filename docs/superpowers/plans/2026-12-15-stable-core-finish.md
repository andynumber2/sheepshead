# Finishing Stable Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the misdeal rule (#35), the Brent rule option (#230), an all-or-nothing game start (#232), and the leaster blind fix (#242) in one pull request.

**Architecture:** The shared engine detects a misdeal and owns scoring. The server stamps the time a redeal is allowed and enforces it. One shared function reads stored settings, so a missing value means the same thing everywhere. Starting a game becomes one D1 batch that includes the new seats and checks them.

**Tech Stack:** React 18 and Vite, Cloudflare Pages Functions, D1 (SQLite), Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-stable-core-finish-design.md`

## Global Constraints

- Work only in this worktree, on branch `feat/stable-core-finish`. Never push, merge, deploy, or touch GitHub from a task.
- No em dash in anything you write (code, comments, docs, commit messages). Do not use the word "shape" unless it is a physical one, or filler such as "honestly".
- Avoid ternaries where an `if` is clear. Never nest them.
- Fix root causes, not symptoms.
- Both new options are ON by default. Missing in stored settings means on. Stored `0` or `false` means off.
- Setting keys: `misdeal`, `brent_rule`. Labels: "Misdeal: no face, no ace, no trump" and "Brent rule". No tooltips.
- No database migration. No change to bot strategy or `docs/BOTS.md`.
- Conflict response: status 409, message `The game changed. Please try again.`
- Shell: no `2>/dev/null`, no `$VAR` or `$(...)`, no inline `python3 -c` or `node -e`, and one git command per Bash call. Commit with `git commit -F - <<'EOF'`.
- Every commit message ends with these two lines:
  `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01Amg4LghwXH91jBXTiezjGg`
- Before each commit, `npm test` passes in full (root and frontend).

## Review Focus

1. The redeal is itself a misdeal: a new hand number, a new 10-second wait, and a late press for the old hand does nothing. (Task 5)
2. A misdeal after doublers: the multiplier survives the redeal, and survives a pause during the misdeal. (Task 5)
3. A doubler or Schwanzer redeal inside the bot run of a starting game deals to all five seats, including the new ones. (Task 4)
4. Someone leaves a waiting game while the last seat is being filled: nobody unseated is dealt in, and the caller gets 409. (Task 4)
5. The page is reloaded, or the tab sleeps, during the countdown: the button appears only after the remaining time, and is never stuck. (Task 7)

## File Map

| File | Responsibility |
|---|---|
| `shared/gameSettings.js` (new) | The one place that decides how stored settings are read |
| `functions/api/_deal.js` (new) | Deals a hand with a game's settings applied, and stamps the misdeal wait |
| `shared/gameEngine.js` | Misdeal detection, misdeal view, Brent scoring, leaster blind hiding |
| `functions/api/_startGame.js`, `_seats.js` | All-or-nothing start |
| `functions/api/games/[id]/action.js`, `_botHelpers.js` | The `redeal` action, dealer handling |
| `shared/recapDigest.js`, recap components and pages | Misdeal history |
| `frontend/src/components/MisdealPanel.jsx` (new) | The misdeal screen |

---

### Task 1: Both game options, end to end

**Files:**
- Create: `shared/gameSettings.js`, `shared/gameSettings.test.js`, `tests/functions/gameOptions.test.js`
- Modify: `shared/settingsSummary.js`, `functions/api/games/index.js`, `functions/api/games/[id]/index.js`, `functions/api/games/[id]/settings.js`, `frontend/src/components/GameOptionsPanel.jsx`, `frontend/src/pages/LobbyPage.jsx`, `frontend/src/pages/GamePage.jsx`, `tests/functions/helpers.js`
- Test: the existing tests beside those files

**Interfaces:**
- Produces: `readSettings(raw) -> object`. Copies `raw` and sets each boolean key to a real boolean: `null` or `undefined` becomes the default, anything else becomes `!!value`. Non-boolean keys pass through.
- Produces: `BOOLEAN_SETTINGS = { is_test_mode: false, reveal_partner: false, double_on_bump: false, johnny_blitz: false, misdeal: true, brent_rule: true }`, the read defaults.
- `double_on_bump` still defaults to true when a game is CREATED. That stays in `games/index.js`.

- [ ] **Step 1: Write failing tests for `readSettings`:** `{}` gives the defaults above; `{ misdeal: 0, brent_rule: false }` gives both false; `{ johnny_blitz: 1 }` gives true; `no_pick_variant` and `doubler_multiplier` pass through; the input is not mutated.
- [ ] **Step 2: Run `npx vitest run shared/gameSettings.test.js`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement `shared/gameSettings.js`.** Run again. Expected: PASS.
- [ ] **Step 4: Summary text, test first.** `formatSettingsSummary` reads its input through `readSettings` and returns, for example, `Leasters · Partner: shown · DOB: on · Johnny Blitzing: off · Misdeal: on · Brent rule: on`. Add a test that missing `misdeal` and `brent_rule` render as on. Update the existing expectations.
- [ ] **Step 5: Server, test first** in `tests/functions/gameOptions.test.js`, following `johnnyBlitz.test.js`. For each of the two keys: create stores it and defaults to true, and a non-boolean value is coerced to the default; the game GET returns true for a game without the key; PATCH false is stored and returned as false; PATCH with `1` returns 400 and `<key> must be a boolean.`; changing another setting does not add or change it.
- [ ] **Step 6: Implement the server side.** Use `readSettings` in the lobby list, the game GET, and the PATCH response in place of the `!!` lists. In `settings.js`, loop over `['reveal_partner', 'double_on_bump', 'johnny_blitz', 'misdeal', 'brent_rule']` for validation and for the `json(?)` updates, with the same error text as today.
- [ ] **Step 7: Keep API tests deterministic.** In `tests/functions/helpers.js`, add `misdeal: false` to the default settings in `seedGame` and `seedHumanGame` (a random misdeal would otherwise break about 1 test deal in 2,150). `seedHumanGame`'s `settings` override still wins. Say why in a comment.
- [ ] **Step 8: Frontend, test first.** `GameOptionsPanel`: checkboxes with the two labels, both checked when `values` lacks the keys; create mode's `onChange` sends all six fields; update mode sends only changed fields; the read-only view lists both as On or Off. `LobbyPage`: both keys are in the create request and default to true. The lobby list's one-line description does not mention them.
- [ ] **Step 9: Implement the frontend.** Adding two more copies of the per-field state would be the sixth copy, so hold the form as one object in `GameOptionsPanel` and the local settings as one object in `GamePage`, filled through `readSettings`. Keep today's behavior, including `double_on_bump ?? true` in the create form.
- [ ] **Step 10: Run `npm test` and `npm run build`.** Expected: both pass. Commit: `feat: add the misdeal and Brent rule game options`.

---

### Task 2: Brent rule scoring and the leaster blind

**Files:**
- Modify: `shared/gameEngine.js` (`computeScores`, `getPlayerView`), `docs/RULES.md`
- Test: `shared/gameEngine.test.js`

**Interfaces:**
- Consumes: nothing from Task 1. The engine reads `state.brent_rule`, where missing means on. Task 3 sets it at deal time.

- [ ] **Step 1: Write failing scoring tests** beside "picker team takes no tricks". With `brent_rule: false`, a trickless picker team at x3 scores picker -9 + 3 = -6, partner -3, each opponent +3, and with a x2 blitz -12, -6, +6. With `brent_rule: true`, and with the key missing: -9, 0, +3. Going alone with no tricks, and a losing team that took one trick, score the same on and off. Every case sums to zero.
- [ ] **Step 2: Write failing log tests.** The log contains `Brent rule: only the picker pays.` exactly when the Brent scoring branch was used: not when off, not when going alone, not when the team took a trick, and not in a leaster.
- [ ] **Step 3: Write a failing view test.** For a leaster in progress, `getPlayerView(state, uid).leasterBlind` is two `{ id: 'HIDDEN', hidden: true }` entries for every player, and the JSON of the view contains neither blind card id outside the viewer's own data. After the last trick, the winner still has the blind's points.
- [ ] **Step 4: Run `npx vitest run shared/gameEngine.test.js`.** Expected: the new tests fail.
- [ ] **Step 5: Implement.** Hide `leasterBlind` in `getPlayerView` the way `blind` is hidden, and cope with states that have no `leasterBlind`.
- [ ] **Step 6: Update `docs/RULES.md`:** name the Brent rule, describe on and off with the x3 example, and say it is a game option that is on by default.
- [ ] **Step 7: Run `npm test`.** Expected: pass. Commit twice: `feat: make the Brent rule optional when scoring` and `fix: hide the leaster blind until it is awarded`.

---

### Task 3: Misdeal detection and view

**Files:**
- Create: `functions/api/_deal.js`, `tests/functions/misdeal.test.js`
- Modify: `shared/gameEngine.js`, `functions/api/_botHelpers.js` (`dealNextHand`), `functions/api/_startGame.js`, `functions/api/games/[id]/index.js`, `tests/functions/helpers.js`, `docs/RULES.md`
- Test: `shared/gameEngine.test.js`

**Interfaces:**
- Consumes: `readSettings(raw)` from `shared/gameSettings.js`.
- Produces (engine): `findMisdeal(playerIds, hands) -> userId | null`. `dealHand(..., { johnnyBlitz = false, misdeal = false } = {})` returns `phase: 'misdeal'` and `misdeal: { userId }` for a misdeal, otherwise `phase: 'picking'` and `misdeal: null`.
- Produces (server): `MISDEAL_WAIT_MS = 10000` and `dealForGame(playerIds, dealerSeat, handNumber, multiplier, rawSettings, { log = [], lastTrick = [], now = Date.now() } = {}) -> state`, in `_deal.js`. It calls `dealHand`; sets `reveal_partner`, `double_on_bump`, `brent_rule`, `log`, and `lastTrick`; and on a misdeal sets `misdeal.redealAt = now + MISDEAL_WAIT_MS` and appends the log line `Misdeal: <playerMarker> has no face, no ace, no trump.`
- Produces (GET): in the misdeal phase, `state.misdeal` is `{ userId, secondsLeft }`, where `secondsLeft = Math.max(0, Math.ceil((redealAt - now) / 1000))`. `redealAt` is not sent.
- Produces (test helper): `rigDeals(...deals)`, described in Step 1.

- [ ] **Step 1: Add `rigDeals` to `tests/functions/helpers.js`.** Each deal is `{ blind: [2 ids], hands: [5 arrays of 6 ids, in seat order] }`, or `null` for a real random deal. It spies on `Math.random` so that successive shuffles produce those decks, then falls back to the real function. Returns the spy so tests can restore it. Export two fixtures: `MISDEAL_DEAL` (seat 1 holds `7C 8C 9C 7S 8S 9S`) and `PLAIN_DEAL` (no seat qualifies). To reach a target deck with the engine's shuffle: start from `createDeck()`, and for `i` from 31 down to 1 find the target card's index `j` in positions 0 to `i`, emit `(j + 0.5) / (i + 1)`, then swap `i` and `j`.
- [ ] **Step 2: Write failing engine tests.** `findMisdeal`: six of the nine 7s, 8s, and 9s of C, S, H qualifies; swapping one card for `10C`, `7D`, `KH`, `JC`, or `AS` does not. `dealHand` with the option and a rigged deal gives the misdeal phase; without the option it gives `picking`. Picking, passing, and playing all throw during a misdeal.
- [ ] **Step 3: Write failing view tests.** During a misdeal, every player's view, and a spectator's, has all 30 cards and the blind with real ids. In `picking`, other hands and the blind are hidden as before.
- [ ] **Step 4: Implement the engine part.** Run `npx vitest run shared/gameEngine.test.js`. Expected: PASS.
- [ ] **Step 5: Write failing server tests** in `tests/functions/misdeal.test.js` with settings `{ misdeal: true }`. A first deal that is a misdeal is stored with `redealAt` about 10 seconds ahead, no bot has acted (the only `hand_actions` row is `deal`), and the log names the player. GET returns all hands and a `secondsLeft` from 1 to 10, and no `redealAt`. With `misdeal: false` the same deal goes to picking. With the key removed from the stored settings it is a misdeal. A misdeal is also detected when `dealNextHand` deals it. `brent_rule: false` in the settings reaches `state.brent_rule`.
- [ ] **Step 6: Implement `_deal.js`** and use it in `dealNextHand` and `startGame` in place of the duplicated setup. Add the countdown to the GET for both the player view and the raw test-mode admin state.
- [ ] **Step 7: Update `docs/RULES.md`:** the misdeal rule, what the table sees, the 10-second wait, same dealer, no score, the multiplier carries over, and a game option that is on by default.
- [ ] **Step 8: Run `npm test`.** Expected: pass. Commit: `feat: stop the hand on a misdeal and show every card`.

---

### Task 4: All-or-nothing game start

**Files:**
- Modify: `functions/api/_startGame.js`, `functions/api/_seats.js`, `functions/api/games/[id]/join.js`, `functions/api/games/[id]/fill-with-bots.js`, `functions/api/games/index.js`, `tests/functions/helpers.js`
- Create: `tests/functions/startGame.test.js`

**Interfaces:**
- Produces: `startGame(DB, gameId, game, newSeats = [])`, where `newSeats` is `[{ userId, seat, isBot, botType }]`. It inserts those seats in the start batch, with `last_seen_at = datetime('now')` for humans only. Callers no longer insert the seats that complete a game.
- Produces: `loadSeats` accepts override entries for users who have no row yet: `{ added: { seat, is_bot, bot_type } }`. Those are returned as normal seats (`stand_in: null`, `leave_after_hand: false`), in seat order. Every function in the bot run already passes `seatOverrides` along, so `startGame` passes the new seats that way and `processBotTurns`, `finishHand`, and `dealNextHand` need no new parameter.
- Produces: `seatsChanged(DB, gameId, seatsBefore) -> Promise<boolean>` in `_seats.js`. True when the stored `(user_id, seat)` pairs differ from `seatsBefore`.

**How it must work:**
- `startGame` reads the stored seats, merges in `newSeats`, and throws `ConflictError` unless the result is exactly five different users in seats 0 to 4.
- Batch order: for a paused game, the version guard stays first (through `commitGame`). Then the seat inserts. Then the games update, which also acts as the seat guard: `status` becomes `'active'` only if it is currently `'waiting'` and `game_players` holds exactly the five dealt `(seat, user_id)` pairs, and becomes `NULL` otherwise. `games.status` is `NOT NULL`, so a mismatch fails and rolls back the whole batch. Then the rest, as today.
- If the batch fails, check whether the game's status is no longer `waiting` or `seatsChanged` is true. If so, throw `ConflictError`. Otherwise rethrow the original error.
- `join.js` and `fill-with-bots.js` return 409 for `ConflictError`, and log other failures with `console.error` before returning 500. `join.js` also returns 409 when its insert of a seat that is not the last one fails because the seats changed. That insert and the `updated_at` write go in one batch.
- Test-mode create passes its four bots as `newSeats`. If the start fails, the admin stays alone in the waiting game.

- [ ] **Step 1: Add a test helper `failFirstBatch(DB)`** to `helpers.js`: a Proxy like the existing ones that adds a statement violating a NOT NULL constraint to the end of the first `batch` call, so D1 really rolls it back.
- [ ] **Step 2: Write failing tests** in `tests/functions/startGame.test.js`:
  - A failed start through fill returns 500, leaves the original seats, `waiting` status, no `hands` row, and no `game_state` row. Calling fill again returns 200 and deals.
  - The same for a human joining the last seat, and for filling a paused game (its state and version are unchanged).
  - Two humans joining the last seat at once: one 200 and one 409 with the conflict message; five seats, one deal. Cover a new game and a paused game.
  - Two fill requests at once on a new game: one 200 and one 409, one deal.
  - Two humans joining the same seat when it is not the last one: one 200 and one 409, no server error.
  - A seated player leaves between the seat read and the batch: 409, and the game stays `waiting` with the remaining seats.
  - A starting game whose bots all pass with doublers on, and one with Schwanzers on, deals hand 2 to all five seats with five `hand_players` rows. Rig the deal, or call `processBotTurns` with added seats, so this does not depend on luck.
  - Test-mode create still starts with five seats. With a failed start, only the admin is seated.
- [ ] **Step 3: Run `npx vitest run tests/functions/startGame.test.js`.** Expected: the failure and race tests fail.
- [ ] **Step 4: Implement as described above.**
- [ ] **Step 5: Run `npm test`.** Expected: pass, including `lifecycle.test.js` unchanged. Commit: `fix: fill the last seat and start the game in one write`.

---

### Task 5: The redeal action

**Files:**
- Modify: `functions/api/games/[id]/action.js`, `functions/api/_botHelpers.js` (`dealNextHand`), `functions/api/_startGame.js`
- Test: `tests/functions/misdeal.test.js`

**Interfaces:**
- Consumes: `dealForGame`, `state.misdeal.redealAt`, `rigDeals`, `MISDEAL_DEAL`, `PLAIN_DEAL`.
- Produces: action `redeal` with payload `{ hand_number }`.
- Produces: `dealNextHand`'s options gain `dealerSeat`, the next dealer's seat, defaulting to `(prevState.dealerSeat + 1) % 5`. The paused state stores it as `nextDealerSeat`. `startGame` uses `paused.nextDealerSeat ?? (paused.dealerSeat + 1) % 5`, so games paused before this release still work.

**How it must work, in order:**
1. `hand_number` must be an integer, otherwise 400.
2. After loading the game and state, and before the "Game is not active" check: if the game is not active, or the phase is not `misdeal`, or the hand number differs, return `{ ok: true }` and write nothing. This also covers a retry after losing a race, and a player removed by the first press.
3. The caller must be a seated playing human (`isPlayingHuman`), otherwise 403.
4. Before `redealAt`, return 400 with `You can deal again in N seconds.`
5. Mark the hand `variant = 'misdeal'` and complete, add `--- Hand N complete ---` to the log (this is the line the log turns into a recap link), and call `dealNextHand` with the same `dealerSeat` and `multiplier: state.doublerMultiplier`. Do not record a `redeal` row in `hand_actions`, because replay rejects unknown types.
- `rewind_play` and `rewind_trick` return 400 with `There is nothing to rewind during a misdeal.`

- [ ] **Step 1: Write failing tests.** Move time by editing `misdeal.redealAt` in the stored state, not by waiting.
  - Too early: 400, and nothing changes.
  - After the wait, any seated human can redeal: hand 2, same dealer seat, hand 1 stored as `misdeal` and complete, no `score_events` rows, and bots act up to the first human.
  - The multiplier 4 carries over, to the state and to `settings_json`.
  - Two presses at once: both 200, one new hand. A second press afterwards: 200, no change.
  - The redeal is also a misdeal: hand 2 has its own wait, a press for hand 1 does nothing, and a press for hand 2 is too early.
  - A bad `hand_number` gives 400. A spectator, and a stood-in player, get 403.
  - A seat set to leave: redeal removes it and pauses. Filling the seat resumes with the same dealer seat, hand 2, and the same multiplier. The second presser, including the removed player, gets 200.
  - `leave_now` during a misdeal keeps the phase. The last human leaving ends the game, and a later redeal press returns 200.
  - An absent player can be replaced during a misdeal.
  - Turning the option off during a misdeal applies to the redeal.
  - Both rewind actions are rejected in a test-mode game.
- [ ] **Step 2: Run `npx vitest run tests/functions/misdeal.test.js`.** Expected: the new tests fail.
- [ ] **Step 3: Implement as described above.**
- [ ] **Step 4: Run `npm test`.** Expected: pass. Commit: `feat: let any seated player redeal after a misdeal`.

---

### Task 6: Misdeal in the recap and replay

**Files:**
- Modify: `shared/recapDigest.js`, `frontend/src/components/recap/MetaStrip.jsx`, `frontend/src/components/recap/BlindStrip.jsx`, `frontend/src/pages/RecapPage.jsx`
- Test: `shared/recapDigest.test.js` (or the existing digest test file), `frontend/src/pages/RecapPage.test.jsx`, `frontend/src/pages/DetailedReplayPage.test.jsx`, `tests/functions/misdeal.test.js`

**Interfaces:**
- Produces: the digest gains `misdeal: { userId } | null`, and `blind` is filled for variant `misdeal` as well as `normal`.

- [ ] **Step 1: Write failing tests.**
  - Digest: a deal-only action list with stored variant `misdeal` gives the misdealt player, all dealt hands, the blind, no tricks, and `pickerBuried: null`. Other variants give `misdeal: null`.
  - API: the recap of a misdealt hand is 404 during the misdeal and 200 after the redeal.
  - `RecapPage`: shows the variant "Misdeal", the text `Sam had no face, no ace, no trump. The hand was dealt again.`, all five dealt hands with names, and the blind labelled "Blind". No trick table, no scores, no "Green outline" legend.
  - `DetailedReplayPage`: renders a misdealt hand with its dealt cards and no error.
- [ ] **Step 2: Implement.** Give `BlindStrip` a label prop that defaults to today's "Blind (picked up)".
- [ ] **Step 3: Run `npm test` and `npm run build`.** Expected: pass. Commit: `feat: show misdeals in the recap and replay`.

---

### Task 7: The misdeal screen

**Files:**
- Create: `frontend/src/components/MisdealPanel.jsx`, `frontend/src/components/MisdealPanel.test.jsx`
- Modify: `frontend/src/pages/GamePage.jsx`, `frontend/src/index.css`
- Test: `frontend/src/pages/GamePage.test.jsx`

**Interfaces:**
- Consumes: `state.misdeal = { userId, secondsLeft }`, `state.hands`, `state.blind`, `state.handNumber`, and the action `redeal` with `{ hand_number }`.
- Produces: `MisdealPanel({ state, players, canRedeal, onRedeal, busy })`.

**What it shows:** a heading `Misdeal: Sam has no face, no ace, no trump`; one row per player in seat order with the name and six face-up cards, using the existing `Card` component; the misdealt row highlighted by more than color alone; the blind; and then one line at the bottom:
- while counting: `You can deal again in 7 seconds` (`1 second` in the singular)
- afterwards, for a seated human (`canRedeal`): the button `Deal again`, disabled while `busy`
- afterwards, for spectators and stood-in players: `Waiting for a player to deal again`

During a misdeal the panel takes the place of the seats, trick area, and action panel. The options, game controls, and game log stay. It must be usable on a phone-width screen.

**Countdown:** when a misdeal with a new `handNumber` first appears, work out a local end time from `secondsLeft`. Later polls for the same hand do not restart it. Compute the remaining time from the end time on each tick, so a sleeping tab catches up.

- [ ] **Step 1: Write failing panel tests** with fake timers: all 32 cards are shown; the heading and highlighted row name the right player; no button before the time is up; the button appears at zero; a re-render with a lower `secondsLeft` does not restart the countdown; a new hand number does; mounting with `secondsLeft: 0` shows the button at once; a late tick after a long sleep shows the button; `canRedeal: false` never shows it.
- [ ] **Step 2: Write failing `GamePage` tests:** in the misdeal phase the panel renders, the action panel does not, and the game controls and log do. Clicking "Deal again" calls `api.games.action(7, 'redeal', { hand_number: 1 }, null)` and then refreshes. If the request fails, the page refreshes and stays usable instead of showing the full-page error. No auto-play or bot-play timer fires.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test` and `npm run build`.** Expected: pass. Commit: `feat: add the misdeal screen`.

---

### Task 8: Check in the running app

No product code is committed in this task.

- [ ] **Step 1:** Run the app locally with a fresh local database in this worktree. Write the rigged misdeal state straight into the local database, so no rigging exists in the code.
- [ ] **Step 2:** In a browser, at desktop and phone widths: the misdeal screen, the countdown, the button, the redeal with the same dealer and unchanged scores, the log link, the recap, and the replay. Save screenshots outside the repo's tracked files.
- [ ] **Step 3:** Both options appear in create game, change options, the read-only view, and the summary. Turn each off and on.
- [ ] **Step 4:** Create a game, fill it with bots, and play a hand through, as a regression check.
- [ ] **Step 5:** Stop only the servers this task started. Confirm `git status` is clean.
