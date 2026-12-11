# Game Endings and Leaving Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Players can leave after a hand or right away, absent or idle players can be replaced by a bot, a game pauses for a new player instead of freezing, the admin role can move, and games reach a real end.

**Architecture:** Three new seat columns on `game_players` (`leave_after_hand`, `stand_in`, `last_seen_at`) and `games.admin_user_id`. Seat changes that touch a running hand are new action types in `action.js`, so they ride the existing version-guarded `commitGame` batch. One shared start routine and one shared "next hand" routine replace the three copies of the start code and the two copies of the doubler redeal; the next-hand routine is where a game pauses or ends.

**Tech Stack:** Cloudflare Pages Functions, D1 (SQLite), React 18, Vitest with an in-memory D1 (`tests/functions/helpers.js`), Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-11-game-endings-design.md`

## Global Constraints

- No em dashes anywhere (code, comments, copy, commits). No nested ternaries; keep ternaries rare.
- New action types (`leave_after_hand`, `leave_now`, `replace_with_bot`, `take_seat_back`) never insert `hand_actions` rows. `replayActions` does not know them, and recaps must not change.
- Every write that changes a running hand's seats goes in the same `commitGame` batch as the state.
- Play History copy, exact (`{m}` is `playerMarker(userId)` from `shared/gameEngine.js`):
  - `{m} will leave the game after this hand.`
  - `{m} will stay in the game.`
  - `{m} left. A bot will finish the hand.`
  - `{m} was replaced by a bot.`
  - `{m} is back.`
- Leave now confirmation, exact: `Leave now? A bot will finish this hand for you, and its result counts toward your score.`
- Timings, exact: presence write when `last_seen_at` is empty or older than 30 seconds; absent after 2 minutes; idle after 60 seconds; stale game after 2 hours.
- All behavior goes through the HTTP API so the future mobile app gets it for free. The only client duty is polling `GET /api/games/:id` (or a later check-in call).
- Commits end with the session's attribution lines.

## Review Focus

1. A leave toggle and the hand's last card arriving at the same moment, in either order: the toggle is never dropped. If the card commits first, the toggle's retry applies to the new hand (the player leaves after that one). Test both orders in Task 4.
2. A doubler redeal (all pass, `doublers` variant) while someone is set to leave: the game pauses and the doubled multiplier survives the restart. Deterministic test in Task 4.
3. A hand that ends inside the same request that made a stand-in (Schwanzer resolved right after `leave_now`): the stand-in seat must still be removed. Test in Task 5 (via `seatOverrides`).
4. A replaced player's open tab sending `play_card`: rejected with 403, the bot's turn unaffected. Test in Task 5.
5. Restarting a paused game: hand N + 1, dealer one seat on, no UNIQUE error on `hands`, `game_state.version` increments. Test in Task 3.

---

## File Structure

- Create `migrations/0004_game_endings.sql`: the four columns and the backfill.
- Create `functions/api/_seats.js`: seat reads with overrides, human counting, admin handoff, game end, presence, replaceable players, stale sweep. One responsibility: who sits where and what that means.
- Create `functions/api/_startGame.js`: `startGame`, used by join, fill-with-bots, and test-mode create.
- Modify `functions/api/_botHelpers.js`: export `getNextActor` and `applyBotDecision`; add `dealNextHand`; `finishHand` and `resolveNoPick` call it; `processBotTurns` treats stand-in seats as bots and accepts `seatOverrides`.
- Modify `functions/api/games/[id]/action.js`: new action types, stand-in rejection, doubler path calls `dealNextHand`.
- Create `functions/api/games/[id]/admin.js` (Make admin) and `functions/api/games/[id]/end.js` (End game).
- Modify `functions/api/games/[id]/leave.js`, `join.js`, `fill-with-bots.js`, `index.js`, `settings.js`, `functions/api/games/index.js`.
- Modify `frontend/src/lib/api.js`, `frontend/src/pages/GamePage.jsx`, `frontend/src/pages/LobbyPage.jsx`.
- Tests: new `tests/functions/seats.test.js`, `tests/functions/lifecycle.test.js`, `tests/functions/standIns.test.js`, `tests/functions/endings.test.js`; extend `tests/functions/helpers.js`, `frontend/src/pages/GamePage.test.jsx`; new `frontend/src/pages/LobbyPage.test.jsx`.

---

### Task 1: Schema and the admin role (#137)

**Files:**
- Create: `migrations/0004_game_endings.sql`
- Create: `functions/api/games/[id]/admin.js`
- Modify: `functions/api/games/index.js` (create sets `admin_user_id`, `last_seen_at`; list reads `admin_user_id`), `functions/api/games/[id]/index.js:52-81`, `functions/api/games/[id]/settings.js:16`
- Modify: `tests/functions/helpers.js` (add helpers below)
- Test: `tests/functions/seats.test.js`

**Interfaces:**
- Produces: columns `game_players.leave_after_hand INTEGER NOT NULL DEFAULT 0`, `game_players.stand_in TEXT` (NULL, `'left'`, or `'replaced'`), `game_players.last_seen_at TEXT`, `games.admin_user_id INTEGER REFERENCES users(id)`.
- Produces: `POST /api/games/:id/admin` body `{ user_id }` → `{ ok: true }`.
- Produces test helpers in `tests/functions/helpers.js`:
  - `createHuman(DB) -> Promise<{ userId: number, cookie: string }>` (is_bot 0).
  - `seedHumanGame(DB, { humans = 2, noPickVariant = 'leasters' } = {}) -> Promise<{ gameId, humans: Array<{ userId, cookie }> }>`: game created by `humans[0]` with `admin_user_id` set, humans seated 0..n-1 with `last_seen_at = datetime('now')`, then started by the real fill-with-bots handler as `humans[0]`.
  - `callHandler(handler, DB, gameId, { method = 'POST', body, cookie }) -> Promise<Response>` for any `[id]` handler.
  - `getGame(DB, gameId, cookie) -> Promise<object>`: calls the GET handler in `functions/api/games/[id]/index.js`, returns parsed JSON.

- [ ] **Step 1: Write the failing tests** in `tests/functions/seats.test.js`

```js
test('migration backfills admin_user_id from created_by', async () => {
  const { gameId, humans } = await seedHumanGame(DB)
  const row = await DB.prepare('SELECT admin_user_id FROM games WHERE id = ?').bind(gameId).first()
  expect(row.admin_user_id).toBe(humans[0].userId)
})

test('GET reports the admin from admin_user_id, not created_by', async () => {
  const { gameId, humans } = await seedHumanGame(DB)
  await DB.prepare('UPDATE games SET admin_user_id = ? WHERE id = ?').bind(humans[1].userId, gameId).run()
  const game = await getGame(DB, gameId, humans[1].cookie)
  expect(game.admin_user_id).toBe(humans[1].userId)
  expect(game.is_admin).toBe(true)
  expect(game.players.find(p => p.user_id === humans[1].userId).is_game_admin).toBe(true)
})

test('admin hands the role to another seated human', async () => {
  const { gameId, humans } = await seedHumanGame(DB)
  const res = await callHandler(adminPost, DB, gameId, { body: { user_id: humans[1].userId }, cookie: humans[0].cookie })
  expect(res.status).toBe(200)
  expect((await getGame(DB, gameId, humans[0].cookie)).admin_user_id).toBe(humans[1].userId)
})

test('non-admin cannot hand over the role', async () => {
  const { gameId, humans } = await seedHumanGame(DB)
  const res = await callHandler(adminPost, DB, gameId, { body: { user_id: humans[1].userId }, cookie: humans[1].cookie })
  expect(res.status).toBe(403)
})

test('role cannot go to a bot or to someone not seated', async () => {
  const { gameId, humans } = await seedHumanGame(DB)
  const bot = await DB.prepare(
    'SELECT gp.user_id FROM game_players gp JOIN users u ON u.id = gp.user_id WHERE gp.game_id = ? AND u.is_bot = 1 LIMIT 1'
  ).bind(gameId).first()
  const outsider = await createHuman(DB)
  for (const target of [bot.user_id, outsider.userId]) {
    const res = await callHandler(adminPost, DB, gameId, { body: { user_id: target }, cookie: humans[0].cookie })
    expect(res.status).toBe(400)
  }
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/functions/seats.test.js`
Expected: FAIL (no `admin_user_id` column, no `admin.js`).

- [ ] **Step 3: Write `migrations/0004_game_endings.sql`**

Four `ALTER TABLE ... ADD COLUMN` statements with the types above, then `UPDATE games SET admin_user_id = created_by;`. SQLite cannot add a column with a `datetime('now')` default, so `last_seen_at` has no default; inserts of human seats set it.

- [ ] **Step 4: Switch admin reads to `admin_user_id`** (keep the lobby's `JOIN users ON g.created_by` for `created_by_username`: that is the creator, not the admin), set it on create (`functions/api/games/index.js` INSERT), set `last_seen_at = datetime('now')` on the creator's seat insert, and write `admin.js`: caller must equal `admin_user_id` (403); status must not be `complete` (400); target must be seated, `is_bot = 0`, `stand_in IS NULL` (400 otherwise). A plain `UPDATE games SET admin_user_id = ?`. Works in `waiting` and `active`, mid-hand included.

- [ ] **Step 5: Run to verify they pass**

Run: `npx vitest run tests/functions/seats.test.js`
Expected: PASS. Then `npm test`: all pass.

- [ ] **Step 6: Commit**

```bash
git add migrations/0004_game_endings.sql functions/api tests/functions
git commit -m "feat: admin_user_id column and Make admin endpoint (#137)"
```

---

### Task 2: Seat helpers and leaving a waiting game

**Files:**
- Create: `functions/api/_seats.js`
- Modify: `functions/api/games/[id]/leave.js`
- Test: `tests/functions/seats.test.js`

**Interfaces:**
- Produces, in `functions/api/_seats.js`:
  - `loadSeats(DB, gameId, seatOverrides = new Map()) -> Promise<Array<{ user_id: string, seat: number, is_bot: boolean, bot_type: string|null, stand_in: string|null, leave_after_hand: boolean, joined_at: string }>>`. `seatOverrides` is `Map<string userId, { stand_in?: string|null, leave_after_hand?: boolean }>`, applied over the rows read, so a request can see seat changes it has queued but not yet committed.
  - `isPlayingHuman(seat) -> boolean`: `!seat.is_bot && seat.stand_in === null`.
  - `isBotDriven(seat) -> boolean`: `seat.bot_type === 'play' || seat.stand_in !== null`.
  - `reassignAdminStatement(DB, gameId) -> D1PreparedStatement`: one UPDATE that, when the current `admin_user_id` is not a seated playing human, sets it to the seated playing human with the earliest `joined_at` (tie: lowest `game_players.id`), or NULL if none. It reads the table as the batch has left it, so push it after the seat writes.
  - `endGameStatement(DB, gameId) -> D1PreparedStatement`: `status = 'complete'`, `updated_at = datetime('now')`.
- `POST /api/games/:id/leave` now only applies to `waiting` games. In an `active` game it returns 400 `Use leave_now to leave a game in progress.`

- [ ] **Step 1: Write the failing tests** (append to `tests/functions/seats.test.js`). For waiting-game tests, insert a `waiting` game and its seats directly with SQL (no deal).

```js
test('loadSeats applies overrides over stored rows', async () => {
  const { gameId, humans } = await seedHumanGame(DB)
  const id = String(humans[1].userId)
  const seats = await loadSeats(DB, gameId, new Map([[id, { stand_in: 'left' }]]))
  const seat = seats.find(s => s.user_id === id)
  expect(seat.stand_in).toBe('left')
  expect(isPlayingHuman(seat)).toBe(false)
  expect(isBotDriven(seat)).toBe(true)
})

test('admin leaving a waiting game passes the role to the earliest joined human', async () => {
  // waiting game: admin A (joined first), B joined at 10:00, C joined at 09:00, one bot
  // A leaves via leave.js
  // expect admin_user_id === C
})

test('last human leaving a waiting game with bots ends it', async () => {
  // waiting game: one human, two bots; human leaves
  // expect status 'complete'
})

test('leave in an active game is refused', async () => {
  const { gameId, humans } = await seedHumanGame(DB)
  const res = await callHandler(leavePost, DB, gameId, { cookie: humans[1].cookie })
  expect(res.status).toBe(400)
})
```

The two commented tests: build the rows with explicit `joined_at` values, call `leave.js` through `callHandler`, then assert as stated.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/functions/seats.test.js`
Expected: FAIL (`_seats.js` missing; active leave returns 200).

- [ ] **Step 3: Write `_seats.js`, then rewrite `leave.js`**: reject `active` as above; delete the seat; push `reassignAdminStatement`; if `loadSeats` shows no playing humans, push `endGameStatement`; run as one batch. Delete the old test-mode and play-bot branches (the test-mode one never ran: `is_test_mode` is not a column).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/functions/seats.test.js`, then `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add functions/api/_seats.js functions/api/games/[id]/leave.js tests/functions/seats.test.js
git commit -m "feat: seat helpers; leaving a waiting game hands off admin and ends empty games"
```

---

### Task 3: One start routine that can resume a paused game

**Files:**
- Create: `functions/api/_startGame.js`
- Modify: `functions/api/games/[id]/join.js`, `functions/api/games/[id]/fill-with-bots.js`, `functions/api/games/index.js:87-132`
- Test: `tests/functions/lifecycle.test.js`

**Interfaces:**
- Consumes: `processBotTurns` (unchanged signature here), `commitGame`, `loadGameState`.
- Produces: `startGame(DB, gameId, game) -> Promise<object state>`. Reads the seated players by seat. If `game_state` has no row: deals hand 1, dealer seat 0, multiplier 1, INSERTs `game_state`. If a row exists with `phase === 'paused'`: deals hand `paused.handNumber + 1`, dealer `(paused.dealerSeat + 1) % 5`, multiplier `settings.doubler_multiplier ?? 1`, log `paused.log`, `lastTrick` carried; commits through `commitGame` with the loaded version. Both paths: copy `reveal_partner`/`double_on_bump` from settings, insert `hands` row, `deal` action, `hand_players` rows, set `status = 'active'`, run `processBotTurns` on the dealt state, all in one batch.
- `join.js` now also sets `last_seen_at = datetime('now')` on the inserted seat and touches `games.updated_at`. Its one-game check gains `AND gp.stand_in IS NULL` (Task 5 relies on this; add it here since the query is being edited).

- [ ] **Step 1: Write the failing tests** in `tests/functions/lifecycle.test.js`

```js
test('a fresh game still starts at hand 1, dealer 0', async () => {
  const { gameId } = await seedHumanGame(DB)
  const { state } = await readState(DB, gameId)
  expect(state.handNumber).toBe(1)
  expect(state.dealerSeat).toBe(0)
})

test('filling a paused game deals the next hand and keeps the dealer rotation', async () => {
  // seedHumanGame, then simulate a pause after hand 3:
  //   UPDATE game_state: state_json = { ...state, phase: 'paused', handNumber: 3, dealerSeat: 2 }
  //   INSERT hands rows 2 and 3; DELETE one bot seat; UPDATE games SET status = 'waiting'
  // call fill-with-bots as humans[0]
  // expect status 'active', state.handNumber 4, state.dealerSeat 3,
  //   game_state.version one more than before, one hands row for hand 4, 5 hand_players rows for hand 4
})

test('a paused doubler restart keeps the doubled multiplier', async () => {
  // as above, plus settings_json doubler_multiplier = 4
  // expect state.doublerMultiplier 4
})

test('a human joining the last open seat of a paused game restarts it', async () => {
  // paused game with 4 seats; a new human joins via join.js
  // expect status 'active', handNumber paused + 1
})

test('joining a paused game with two open seats does not deal', async () => {
  // paused game with 3 seats; a human joins; expect status 'waiting', no new hands row
})

test('joining an active game is refused', async () => {
  // seedHumanGame; a new human posts join; expect 400 and still 5 seats
})

test('joining touches updated_at', async () => {
  // paused game; set updated_at 3 hours back; a human joins; expect updated_at within the last 5 seconds
})
```

The commented tests: build the paused game with the SQL listed, then call the handler with `callHandler` and assert the listed values.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/functions/lifecycle.test.js`
Expected: FAIL (restart deals hand 1 and hits UNIQUE on `game_state`/`hands`).

- [ ] **Step 3: Write `_startGame.js` and replace the three start blocks with calls to it.** `join.js` calls it when the seat count reaches 5 (it now runs bots too, which matters once a paused game has bots).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/functions/lifecycle.test.js`, then `npm test`
Expected: PASS, including the existing `gameWrites.test.js` fill-with-bots replay test.

- [ ] **Step 5: Commit**

```bash
git add functions/api tests/functions/lifecycle.test.js
git commit -m "refactor: one start routine that resumes paused games"
```

---

### Task 4: Leave after this hand, and pausing or ending at hand end

**Files:**
- Modify: `functions/api/_botHelpers.js`, `functions/api/games/[id]/action.js`
- Modify: `tests/functions/helpers.js` (add `driveUntil`)
- Test: `tests/functions/lifecycle.test.js`

**Interfaces:**
- Consumes: `loadSeats`, `isPlayingHuman`, `reassignAdminStatement`, `endGameStatement` (Task 2).
- Produces, in `_botHelpers.js`:
  - `export function getNextActor(state)` and `export function applyBotDecision(state, userId, view)` (now exported, unchanged).
  - `dealNextHand(DB, gameId, prevState, { multiplier, extraLog = [] }, statements, seatOverrides = new Map()) -> Promise<object state>`. Called by `finishHand` (multiplier 1, `extraLog` empty) and by both doubler paths (`resolveNoPick` and the `pass` case in `action.js`, multiplier doubled, `extraLog` holds the `Doubler!` line). Behavior: departing = seats with `leave_after_hand` or a `stand_in` (after overrides). None: deal as today. Some: push `DELETE` of those seats, `reassignAdminStatement`, then `endGameStatement` if no playing humans remain, else `UPDATE games SET status = 'waiting'`. Return `{ ...prevState, phase: 'paused', log: [...prevState.log, ...extraLog] }` without dealing. The settings `doubler_multiplier` update happens in both cases, so a paused doubler restarts at the doubled stake.
  - `finishHand(DB, gameId, state, statements, seatOverrides = new Map())`: scoring unchanged; the deal moves into `dealNextHand`. The `--- Hand N complete ---` log line is added in both cases.
- Produces action `leave_after_hand`, payload `{ on: boolean, user_id?: number }`. Without `user_id`, or with the caller's own id: any seated playing human. With another id: caller must be the game admin and the target a bot (403 otherwise). Writes `UPDATE game_players SET leave_after_hand = ?` into the batch and appends the `will leave` or `will stay` line. Setting the value it already has is a no-op with no log line.
- In `action.js`, add `const SEAT_ACTIONS = new Set(['leave_after_hand', 'leave_now', 'replace_with_bot', 'take_seat_back'])`. On a retry, these skip the "hand number changed, return 409" rule (`action.js:93-95`) and are re-applied to the fresh state, since they do not depend on which hand is in progress. Tasks 5 and 6 add their types to this set's behavior by being listed here now.
- `dealNextHand` stores the deal action without `rewindHistory` (the `action.js:151` behavior), for both callers.
- Produces test helper `driveUntil(DB, gameId, humans, done, maxSteps = 400) -> Promise<void>`: loop until `await done()` is true. Each step loads the state; if the game is not `active`, stop. Actor = `getNextActor(state)`. Human actor: post `applyBotDecision(state, actor, getPlayerView(state, actor))`'s `{ actionType, payload }` with that human's cookie. Otherwise, in the playing phase, post `bot_play` as `humans[0]`. Throw on a non-200 response or when `maxSteps` runs out.

- [ ] **Step 1: Write the failing tests** (append to `tests/functions/lifecycle.test.js`)

```js
const handsDone = gameId => count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ? AND completed_at IS NOT NULL', gameId)

test('toggling on then off adds two log lines and changes nothing at hand end', async () => {
  const { gameId, humans } = await seedHumanGame(DB)
  await post(DB, gameId, { type: 'leave_after_hand', payload: { on: true } }, humans[1].cookie)
  await post(DB, gameId, { type: 'leave_after_hand', payload: { on: false } }, humans[1].cookie)
  const { state } = await readState(DB, gameId)
  expect(state.log.slice(-2)).toEqual([
    `${playerMarker(humans[1].userId)} will leave the game after this hand.`,
    `${playerMarker(humans[1].userId)} will stay in the game.`,
  ])
  await driveUntil(DB, gameId, humans, async () => (await handsDone(gameId)) >= 1)
  const game = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
  expect(game.status).toBe('active')
})

test('a human set to leave is removed at hand end and the game pauses', async () => {
  // humans[1] toggles on; drive until a hand completes
  // expect status 'waiting', humans[1] has no game_players row, 4 seats,
  //   game_state phase 'paused', score_events exist for humans[1] in hand 1
})

test('the admin set to leave hands the role to the other human at hand end', async () => {
  // humans[0] (admin) toggles on; drive until a hand completes
  // expect admin_user_id === humans[1].userId
})

test('the last human set to leave ends the game at hand end', async () => {
  // seedHumanGame({ humans: 1 }); humans[0] toggles on; drive until hand completes
  // expect status 'complete'
})

test('the admin can set a bot to leave; others cannot', async () => {
  // humans[1] posting { on: true, user_id: <bot id> } gets 403
  // humans[0] posting the same gets 200; drive to hand end; expect status 'waiting', bot gone
})

test('a doubler redeal pauses the game and keeps the doubled stake', async () => {
  // seedHumanGame({ noPickVariant: 'doublers' }) with the human seated so they pick last (dealer seat);
  // build a picking state where the first four have passed by applying the engine's pass() to the stored
  // state for them and saving it (UPDATE game_state). humans[1] toggles leave on; the last picker posts pass.
  // expect hand 1 variant 'no_pick', status 'waiting', settings doubler_multiplier 2, humans[1] seat gone.
  // Then fill with bots: expect state.doublerMultiplier 2 and handNumber 2.
})

test('toggle commits first, then the hand-ending card: player removed at this hand end', async () => {
  // seedHumanGame; drive until exactly one card remains in hand 1 (29 play_card rows) and that
  // card is a bot's (reseed if not, at most 25 tries, same pattern as seedDrivenGame)
  // pauseAfterStateRead: start bot_play (the last card), post leave_after_hand on for humans[1], release
  // expect both 200; expect humans[1] removed and status 'waiting'
})

test('hand-ending card commits first, then the toggle: applied to the next hand, not dropped', async () => {
  // same setup; pauseAfterStateRead: start leave_after_hand on for humans[1], post bot_play (the last card), release
  // expect both 200; status 'active', handNumber 2, humans[1] leave_after_hand = 1, log has the leave line
})
```

The commented tests: assert exactly the values in their comments.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/functions/lifecycle.test.js`
Expected: FAIL (`Unknown action type: leave_after_hand`).

- [ ] **Step 3: Implement `dealNextHand`, rewire `finishHand`, `resolveNoPick`, and the `pass` doubler block in `action.js` to it, and add the `leave_after_hand` case.**

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/functions/lifecycle.test.js`, then `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add functions/api tests/functions
git commit -m "feat: leave after this hand; games pause or end at hand end (#98, #153)"
```

---

### Task 5: Leave now and stand-in bots

**Files:**
- Modify: `functions/api/_botHelpers.js` (`processBotTurns`), `functions/api/games/[id]/action.js`, `functions/api/games/index.js` (one-game check on create)
- Test: `tests/functions/standIns.test.js`

**Interfaces:**
- Consumes: `loadSeats`, `isBotDriven`, `isPlayingHuman`, `reassignAdminStatement`, `endGameStatement`, `dealNextHand`/`finishHand` with `seatOverrides`.
- Produces: `processBotTurns(state, gameId, DB, game, statements, { allowTrick1Lead = false, seatOverrides = new Map() } = {})`. Who acts is decided by `isBotDriven` over `loadSeats(DB, gameId, seatOverrides)`; `seatOverrides` is passed down to `finishHand`/`dealNextHand`.
- Produces action `leave_now` (no payload): caller must be a seated playing human. Pushes `UPDATE game_players SET stand_in = 'left', leave_after_hand = 0`, appends `{m} left. A bot will finish the hand.`, pushes `reassignAdminStatement`. If no playing humans remain (with the override): push `endGameStatement` and skip bot turns. Otherwise run `processBotTurns` with the override.
- In `action.js`, after the membership check: when the caller's seat has a `stand_in` and the type is not `take_seat_back` or `bot_play`, return 403 `A bot is playing your seat.`
- `bot_play` accepts a current player that `isBotDriven`.
- One-game checks (join in Task 3, create here) ignore seats with a `stand_in`.

- [ ] **Step 1: Write the failing tests** in `tests/functions/standIns.test.js`

```js
test('leave now: a bot finishes the hand and the leaver gets its score', async () => {
  // seedHumanGame; humans[1] posts leave_now
  // expect the log line, stand_in 'left', admin unchanged
  // drive until hand 1 completes (driveUntil passes humans[0] only)
  // expect a score_events row for humans[1] in hand 1, humans[1] seat gone, status 'waiting'
})

test('a stand-in seat cannot act for itself', async () => {
  // humans[1] leave_now; then humans[1] posts leave_after_hand { on: true }
  // expect 403
})

test('the leaver can rejoin the paused game from the waiting screen', async () => {
  // humans[1] leave_now; drive until hand 1 completes (status 'waiting'); humans[1] joins this game
  // expect 200 and humans[1] seated again
})

test('the leaver can join another game right away', async () => {
  // humans[1] leave_now; create a second waiting game as another human; humans[1] joins it
  // expect 200
})

test('the last playing human leaving now ends the game at once', async () => {
  // seedHumanGame({ humans: 1 }); humans[0] leave_now
  // expect status 'complete'; hand 1 completed_at IS NULL; no score_events for the game
})

test('admin leaving now hands the role over immediately', async () => {
  // humans[0] leave_now; expect admin_user_id === humans[1].userId before the hand ends
})

test('a seat override is honored when the hand ends inside the same request', async () => {
  // unit level: build a scoring-phase state for a seeded game, call
  // finishHand(DB, gameId, state, statements, new Map([[id, { stand_in: 'left' }]])), run the batch
  // expect that seat deleted and status 'waiting'
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/functions/standIns.test.js`
Expected: FAIL (`Unknown action type: leave_now`).

- [ ] **Step 3: Implement** the `processBotTurns` change, the `leave_now` case, the stand-in rejection, the `bot_play` check, and the create one-game check.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/functions/standIns.test.js`, then `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add functions/api tests/functions/standIns.test.js
git commit -m "feat: leave now with a stand-in bot that finishes the hand (#98)"
```

---

### Task 6: Presence, Replace with bot, Take my seat back (#116)

**Files:**
- Modify: `functions/api/_seats.js`, `functions/api/games/[id]/index.js`, `functions/api/games/[id]/action.js`
- Test: `tests/functions/standIns.test.js`

**Interfaces:**
- Produces, in `_seats.js`:
  - `touchPresenceStatement(DB, gameId, userId) -> D1PreparedStatement`: `UPDATE game_players SET last_seen_at = datetime('now') WHERE game_id = ? AND user_id = ? AND (last_seen_at IS NULL OR last_seen_at < datetime('now', '-30 seconds'))`.
  - `replaceableUserIds(DB, gameId, state) -> Promise<Set<string>>`: seated playing humans who are absent (`last_seen_at IS NOT NULL AND last_seen_at < datetime('now', '-2 minutes')`) or idle (they are `getNextActor(state)` and the newest `hand_actions.created_at` for `state.handNumber` is older than `datetime('now', '-60 seconds')`). Do all time comparisons in SQL.
- `GET /api/games/:id`: when the caller is seated, run `touchPresenceStatement` first. Each player gains `stand_in` (string or null), `leave_after_hand` (boolean), `can_be_replaced` (boolean: in `replaceableUserIds`, not the caller, and the caller is a seated playing human).
- Action `replace_with_bot`, payload `{ user_id }`: caller a seated playing human, target in `replaceableUserIds` and not the caller (400 otherwise). Same writes as `leave_now` on the target's seat, with `stand_in = 'replaced'` and the line `{m} was replaced by a bot.`
- Action `take_seat_back` (no payload): caller's seat must have `stand_in = 'replaced'` (400 otherwise) and the caller must not be in another `waiting`/`active` game with no `stand_in` (409). Clears `stand_in` and `last_seen_at = datetime('now')`, appends `{m} is back.`, runs `processBotTurns` with the override `{ stand_in: null }`. Does not change `admin_user_id`.

- [ ] **Step 1: Write the failing tests** (append to `tests/functions/standIns.test.js`)

```js
test('GET records presence at most every 30 seconds', async () => {
  // set humans[1] last_seen_at to datetime('now', '-10 seconds'); GET as humans[1]; value unchanged
  // set it to datetime('now', '-40 seconds'); GET; value is now within the last 5 seconds
})

test('an absent human can be replaced; a present one cannot', async () => {
  // humans[1] last_seen_at = datetime('now', '-3 minutes'); GET as humans[0]
  // expect can_be_replaced true for humans[1], false for humans[0] and for bots
  // replace_with_bot on humans[0] (present) returns 400; on humans[1] returns 200, stand_in 'replaced'
})

test('a human who sits on their turn for 60 seconds can be replaced', async () => {
  // drive until the next actor is humans[1]; set that hand's hand_actions created_at to datetime('now', '-61 seconds')
  // GET as humans[0]; expect can_be_replaced true for humans[1]
})

test('a present human is not replaceable before 60 seconds on their turn', async () => {
  // drive until the next actor is humans[1]; last_seen_at fresh; newest hand action 30 seconds old
  // GET as humans[0]; expect can_be_replaced false for humans[1]; replace_with_bot -> 400
})

test('replacing a player keeps the game going while the replacer plays on', async () => {
  // The replacer is always a playing human, so a replace can never remove the last one.
  // seedHumanGame({ humans: 2 }); humans[1] last_seen_at 3 minutes back; humans[0] replaces humans[1]
  // expect status 'active'; then humans[0] leave_now; expect status 'complete'
})

test('a replaced player takes the seat back and the game does not pause', async () => {
  // replace humans[1]; humans[1] posts take_seat_back -> 200, stand_in null, log ends with '{m} is back.'
  // drive until hand 1 completes; expect status 'active', humans[1] still seated
})

test('a player who left now cannot take the seat back', async () => {
  // humans[1] leave_now; humans[1] posts take_seat_back -> 400
})

test('a replaced player who joined another game cannot take the seat back', async () => {
  // replace humans[1]; humans[1] joins a second waiting game; take_seat_back -> 409
})

test('a replaced admin taking the seat back does not get the role back', async () => {
  // replace humans[0]; admin is now humans[1]; humans[0] take_seat_back; admin still humans[1]
})
```

For "a player who left now cannot take the seat back", the expected status is 400 (`take_seat_back` passes the stand-in gate, then fails the `'replaced'` check).

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/functions/standIns.test.js`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the helpers, GET fields, and the two actions.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/functions/standIns.test.js`, then `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add functions/api tests/functions/standIns.test.js
git commit -m "feat: presence, Replace with bot, and Take my seat back (#116)"
```

---

### Task 7: End game, stale sweep, and the Game Over list (#76, #153)

**Files:**
- Create: `functions/api/games/[id]/end.js`
- Modify: `functions/api/_seats.js`, `functions/api/games/index.js` (list), `functions/api/games/[id]/index.js`
- Test: `tests/functions/endings.test.js`

**Interfaces:**
- Produces `POST /api/games/:id/end` → `{ ok: true }`. Caller must be the game admin or a site admin (`users.is_admin`), 403 otherwise; status must not be `complete` (400). One batch: `endGameStatement` plus `UPDATE game_state SET version = version + 1 WHERE game_id = ?`, so any action already in flight fails its version guard, retries, and sees the game is not active.
- Produces `sweepStaleGames(DB, gameId = null) -> Promise<void>` in `_seats.js`: `UPDATE games SET status = 'complete' WHERE status IN ('waiting', 'active') AND updated_at < datetime('now', '-2 hours')`, limited to `gameId` when given. Called at the start of the lobby GET (all games) and the game GET (that game).
- `GET /api/games/:id` when `status === 'complete'`: `players` lists every user in this game's `hand_players` or `game_players`, each with `seat` (null if no longer seated) and the usual score fields. The score queries use that same user set.

- [ ] **Step 1: Write the failing tests** in `tests/functions/endings.test.js`

```js
test('the game admin ends a game mid-hand; the hand writes no scores', async () => {
  // seedHumanGame; humans[0] posts end -> 200
  // expect status 'complete'; no score_events for hand 1; a later bot_play returns 400 'Game is not active.'
})

test('a site admin who is not seated can end any game; others cannot', async () => {
  // humans[1] -> 403; a new human with users.is_admin = 1 -> 200
})

test('an action in flight when the game ends does not write', async () => {
  // pauseAfterStateRead: start bot_play, call end, release; expect bot_play not 200 or no new play_card row
})

test('a game idle for 2 hours ends on the next lobby load', async () => {
  // UPDATE games SET updated_at = datetime('now', '-3 hours'); call the lobby GET
  // expect status 'complete' and the game absent from the response
})

test('polling does not keep a game alive', async () => {
  // set updated_at 3 hours back; GET the game as a seated human; expect status 'complete'
})

test('Game Over lists everyone who played, including people who left', async () => {
  // humans[1] toggles leave after hand; drive to hand end (game pauses); admin fills with bots;
  // admin ends the game; GET as humans[0]
  // expect players to include humans[1] with seat null and a score equal to their hand 1 delta
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/functions/endings.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement** `end.js`, `sweepStaleGames`, its two call sites, and the complete-game player list.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/functions/endings.test.js`, then `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add functions/api tests/functions/endings.test.js
git commit -m "feat: End game, 2-hour stale sweep, full Game Over list (#76, #153)"
```

---

### Task 8: Frontend controls

**Files:**
- Modify: `frontend/src/lib/api.js`, `frontend/src/pages/GamePage.jsx`, `frontend/src/pages/LobbyPage.jsx`
- Test: `frontend/src/pages/GamePage.test.jsx`, create `frontend/src/pages/LobbyPage.test.jsx`

**Interfaces:**
- Consumes: the GET fields from Tasks 6 and 7, the actions from Tasks 4 to 6, and the endpoints from Tasks 1 and 7.
- Produces in `api.js`: `games.end(id)` (POST `/games/:id/end`), `games.makeAdmin(id, userId)` (POST `/games/:id/admin`, body `{ user_id }`).
- GamePage, active game (placement is the builder's call; the GUI redesign moves it later):
  - A toggle button for the viewer: label `Leave after this hand` when off, `Stay after this hand` when on, sends `leave_after_hand { on }`.
  - `Leave now`: `window.confirm` with the exact copy from Global Constraints, then `leave_now`, then navigate to `/lobby`. It replaces today's Leave button in active games (waiting games keep `api.games.leave`).
  - For each player with `can_be_replaced`: button `Replace {username} with bot` sending `replace_with_bot { user_id }`.
  - Viewer's seat has `stand_in === 'replaced'`: text `A bot is finishing this hand for you.` and button `Take my seat back` sending `take_seat_back`. `stand_in === 'left'`: text `You left this game. A bot is finishing the hand.`
  - Game admin only: `Make admin` on other playing humans' seats; on bot seats a toggle `Remove after this hand` / `Keep this bot` sending `leave_after_hand { on, user_id }`; `End game` with confirm `End this game for everyone? The current hand won't count.` calling `api.games.end`.
  - The bot-play trigger fires for a current player whose `bot_type === 'play'` or whose `stand_in` is set.
- GamePage, waiting game: the admin also sees `End game`.
- GamePage, Game Over: text `This game has ended.`; the ScoreBoard receives the full player list from GET.
- LobbyPage: for a site admin (`user.is_admin`), each listed game has an `End` button that confirms `End this game for everyone?` then calls `api.games.end` and reloads the list.

- [ ] **Step 1: Write the failing tests.** In `GamePage.test.jsx`, extend the `api` mock with `end`, `makeAdmin`, `leave`. Build game data like `stuckGame()` with the fields each test needs.

```js
test('Leave now asks with the exact copy and sends leave_now on yes', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  // render active game; click 'Leave now'
  expect(window.confirm).toHaveBeenCalledWith('Leave now? A bot will finish this hand for you, and its result counts toward your score.')
  expect(api.games.action).toHaveBeenCalledWith(7, 'leave_now', undefined)  // match the existing action() call style
})

test('Replace button appears only for replaceable players', async () => {
  // players[1].can_be_replaced = true; expect 'Replace Player 2 with bot' and no other Replace button
})

test('a replaced viewer sees Take my seat back', async () => {
  // viewer seat stand_in 'replaced'; click it; expect action 'take_seat_back'
})

test('the bot-play trigger runs for a stand-in seat', async () => {
  // current player is a human with stand_in 'left'; advance fake timers 700 ms; expect action 'bot_play'
})

test('Game Over shows the new text and every player passed in, including ones with no seat', async () => {
  // status 'complete'; players include one with seat null; expect 'This game has ended.' and that username
})

test('only the admin sees Make admin and End game', async () => {
  // render as admin: both present; render as non-admin: neither
})
```

In `LobbyPage.test.jsx`: a site admin sees `End` per game and clicking it (confirm true) calls `api.games.end(id)`; a non-admin sees no `End`.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test --workspace frontend -- GamePage LobbyPage`
Expected: FAIL.

- [ ] **Step 3: Implement** the api methods and UI.

- [ ] **Step 4: Run to verify they pass, then build**

Run: `npm test --workspace frontend`, then `npm test`, then `npm run build`
Expected: all PASS; build succeeds.

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat: leave, replace, admin, and end controls in the game and lobby"
```

---

### Task 9: Manual check in a running game

- [ ] **Step 1:** `npm run db:migrate:local`, then `npm run dev`. Two browser profiles as two humans; fill with bots.
- [ ] **Step 2:** Walk success criteria 1 to 8 in the spec. For the absent case, close one profile's tab and wait 2.5 minutes. Record anything off as a note for the PR.
- [ ] **Step 3:** No commit unless a fix was needed (that fix gets its own failing test first).
- [ ] **Step 4:** The PR body notes that production needs `npm run db:migrate` (migration 0004) before or with the deploy. Do not run it against production.
