# Fewer Database Reads per Poll: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A poll of an open game reads about 130 database rows 16 hands into a game, however long the players' history is, and pages where nothing happens poll every 10 seconds.

**Architecture:** The score query in the game GET handler moves to its own file and reads only today's rows and this game's earlier rows, helped by two replaced indexes. The polling hook tracks when something last happened and picks its interval from that.

**Tech Stack:** Cloudflare Pages Functions, D1 (SQLite), React 18, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-issue-273-polling-reads-design.md`

## Global Constraints

- Every game, day, and lifetime score stays the same, including in test games.
- A normal GET runs at most 7 statements. Do not loosen `tests/functions/getQueryCount.test.js`.
- The hook still returns `{ game, loading, error, refresh }`, and still hands over every answer as a new object, even an unchanged one. Retries in `frontend/src/game/useGameControl.js` rely on that.
- Slow down after 3 minutes (180,000 ms). Slow rate: 10,000 ms. Normal rates stay 2,000 ms (active) and 5,000 ms (waiting).
- No person's name in code, comments, tests, or commit messages. No em dashes. No nested ternaries.
- Never run anything against the production database. The migration needs its own go-ahead.
- Commit steps apply only with subagent-driven execution. Otherwise leave the work uncommitted until told to commit.

## Review Focus

1. A score recorded exactly at midnight in the score time zone: counted once in the game score, and in today's score (Task 1).
2. A player who also played a test game today: that game stays out of the day score shown in a normal game (Task 1).
3. A tap while the page is slow and the connection fails: polling still goes back to the normal rate (Task 2).
4. A `refresh()` that finds a change while the page is slow: polling goes back to normal at once, not up to 10 seconds later (Task 2).
5. A solo game left on the summary screen: it slows down, although a bot is next (Task 2).

---

### Task 1: Read only the score rows that are shown

**Files:**
- Create: `migrations/0006_score_events_date_indexes.sql`
- Create: `functions/api/_scores.js`
- Modify: `functions/api/games/[id]/index.js` (the roster, score, and lifetime queries)
- Modify: `tests/functions/helpers.js` (add `countRowsRead`)
- Test: `tests/functions/pollReads.test.js`

**Interfaces:**
- Produces: `loadGameScores(DB, { gameId, isTestGame, playerSet, dayStart, dayEnd })`, which resolves to a `Map` from user id (number) to `{ game, day }`. `gameId` is a number. `playerSet` is the SQL text already built in the handler, which uses `?1` for the game id.
- Produces: `countRowsRead(DB)`, which returns `{ DB, rows }`. `DB` is a wrapper for the handler, and `rows()` gives the total `meta.rows_read` so far.

- [ ] **Step 1: Add `countRowsRead` to `tests/functions/helpers.js`**

Wrap `prepare` with a Proxy, as `pauseAfterStateRead` does. D1's `first()` drops `meta`, so run `first()` through `all()` and return `results[0] ?? null`. Cover statements with and without `bind`.

- [ ] **Step 2: Write the failing tests in `tests/functions/pollReads.test.js`**

Use `seedHumanGame(DB, { humans: 2 })` and insert `score_events` rows directly, one per seated player per hand, each with a delta of 1 unless noted. Read scores with `getGame`.

| Test name | Setup | Assertions |
|---|---|---|
| `a poll reads the same number of rows however long the history is` | 16 hands today, then add 500 hands in another game 10 days ago | rows before `<= 150`; rows after equal rows before |
| `hands from another game today add about 5 rows each` | 16 hands today, then add 10 hands today in a second, normal game | the increase is `<= 60` |
| `a second game today counts toward the day score only` | 3 hands here, 2 in a second game, all today | `score` 3, `day_score` 5 |
| `a test game today stays out of the day score of a normal game` | 3 hands here, 2 in a game with `is_test_mode: true` | `score` 3, `day_score` 3 |
| `a test game shows its own score and no day score from it` | this game has `is_test_mode: true`, 3 hands here, 2 in a normal game | `score` 3, `day_score` 2 |
| `a game that runs past midnight keeps its whole score` | 4 hands here two days ago, 3 today | `score` 7, `day_score` 3 |
| `a score recorded exactly at midnight counts once, as today` | one hand here with `recorded_at` equal to `getDayScoreRange('America/Chicago')[0]`, one hand 1 second earlier | `score` 2, `day_score` 1 |
| `a finished game still shows the score of someone who left` | rows for all five players and matching `hand_players` rows, then delete one player's `game_players` row and set the game to `complete` | that player is listed with their `score` and `day_score` |

- [ ] **Step 3: Run them and check which ones fail**

Run: `npx vitest run tests/functions/pollReads.test.js`
Expected: the first two tests FAIL on row counts. The score tests PASS, because they describe what must not change.

- [ ] **Step 4: Write the migration**

```sql
-- A poll reads only today's scores and this game's scores, so both lookups need the date.
CREATE INDEX idx_score_events_user_date ON score_events(user_id, recorded_at);
CREATE INDEX idx_score_events_game_date ON score_events(game_id, recorded_at);
DROP INDEX idx_score_events_user;
DROP INDEX idx_score_events_game;
```

- [ ] **Step 5: Implement `loadGameScores` in `functions/api/_scores.js`**

Neither score query may use `GROUP BY` or a per-row test game check, because both make D1 read rows twice. Add the rows up in code.

1. Today: `user_id, game_id, delta` from `score_events` for players in `playerSet`, with `recorded_at >= dayStart AND recorded_at < dayEnd`.
2. Earlier: `user_id, delta` from `score_events` for this game, with `recorded_at < dayStart`.
3. Only if the rows from today include other games: load `id, settings_json` for those games in one query, and leave out the ones where `readSettings(...).is_test_mode` is on. Pass the ids as one JSON value through `json_each`, so the number of games cannot reach D1's limit on bound values.

- [ ] **Step 6: Use it in the GET handler**

- Replace the score query with `loadGameScores`, passing `game.id` and `settings.is_test_mode`.
- Add `LEFT JOIN user_scores` to the roster query for `lifetime_score`, and delete the separate lifetime query.
- Correct the comment above these queries, which calls the old query bounded.

- [ ] **Step 7: Run the server tests**

Run: `npx vitest run tests/functions`
Expected: all PASS, including `getQueryCount.test.js` and `testGameScores.test.js`, both unchanged.

- [ ] **Step 8: Commit**

```bash
git add migrations functions tests
git commit -m "perf: read only today's and this game's scores on each poll (#273)"
```

---

### Task 2: Poll less often when nothing happens

**Files:**
- Modify: `frontend/src/hooks/useGameState.js`
- Modify: `frontend/src/game/decisions.js` (add `awaitsCrackChance`)
- Modify: `frontend/src/game/useGameControl.js:29` (pass the new argument)
- Test: `frontend/src/hooks/useGameState.test.js`, `frontend/src/game/decisions.test.js`

**Interfaces:**
- Consumes: `currentTurnPlayer(state)` from `frontend/src/game/turns.js`.
- Produces: `awaitsCrackChance(game, userId)`, which returns a boolean. `game` is a whole GET answer and `userId` is a string.
- Produces: `useGameState(gameId, fetchFn, keepsNormalRate)`. The third argument is optional: a function from the latest answer to a boolean, `true` meaning "do not slow down". Keep the latest one in a ref, so passing a new function on each render does not restart polling.

- [ ] **Step 1: Write the failing tests for `awaitsCrackChance`**

It is `true` only when all of these hold: there is a state and it is not a leaster; no card of the hand has been played; the viewer is in `pickOrder`, is not the picker, and has not passed; and the player whose turn it is is a different person, neither a bot (`is_bot`) nor played by a stand-in (`stand_in`).

Test `true` for: another person picking before the viewer, and another person burying when the viewer had no turn. Test `false` for: the viewer's own turn; a viewer who passed; a viewer who picked; a bot's turn to lead; a stand-in's turn; a card already played; a leaster; a spectator; and `state: null`.

- [ ] **Step 2: Implement `awaitsCrackChance` in `frontend/src/game/decisions.js`**

Its comment says why it exists (a slow page could miss the 5 seconds in which cracking is possible) and that it can go when #257 makes the server hold the first card.

Run: `npm test -w frontend -- decisions`
Expected: PASS

- [ ] **Step 3: Write the failing hook tests in `useGameState.test.js`**

| Test name | Assertions |
|---|---|
| `slows to 10 seconds after 3 minutes without a change` | after 180 s of the same active answer, the next 10 s bring exactly 1 fetch |
| `a waiting game slows to 10 seconds too` | the same, starting from 5 s polls |
| `a changed answer brings back the normal rate` | when slow, a poll returns a different answer, and the next 2 s bring 1 fetch |
| `a tap or a key press asks at once and brings back the normal rate` | when slow, `pointerdown` on `document` fetches at once, and the next 2 s bring 1 more; the same for `keydown` |
| `a tap at the normal rate does not add a fetch` | `pointerdown` after 1 s causes no extra fetch |
| `a tap brings back the normal rate even if that request fails` | when slow, the fetch after the tap rejects, and the next one comes 2 s later |
| `refresh() that finds a change brings back the normal rate` | when slow, `refresh()` returns a different answer, and the next 2 s bring 1 fetch |
| `coming back to the tab starts at the normal rate` | when slow, hide then show: 1 fetch at once, and 1 more within 2 s |
| `does not slow down while keepsNormalRate says so` | with `() => true`, fetches still come every 2 s after 180 s |
| `hands over a new object for an unchanged answer` | `result.current.game` is a different object after a poll with equal content |
| `removes its listeners on unmount` | after unmount when slow, `pointerdown` and `keydown` cause no fetch |

- [ ] **Step 4: Run them to make sure they fail**

Run: `npm test -w frontend -- useGameState`
Expected: the tests about slowing down FAIL. Every test that was there before still PASSES.

- [ ] **Step 5: Implement it in `useGameState.js`**

- Keep the time of the last sign of life, reset by a changed answer from any fetch, by `pointerdown` or `keydown` on `document` (capture phase, so a component that stops the event cannot hide it), and by the tab becoming visible.
- Compare answers with `JSON.stringify`.
- Choose the interval after every fetch, including `refresh()`. After a failed fetch, choose it from the last good answer. With no good answer yet, do what the hook does today.
- Restart the timer only when the interval changes, so `refresh()` does not disturb the rhythm. There is never more than one timer.

- [ ] **Step 6: Pass the exception from `useGameControl.js`**

`useGameState(gameId, api.games.get, game => awaitsCrackChance(game, String(user.id)))`

- [ ] **Step 7: Run all frontend tests**

Run: `npm test -w frontend`
Expected: all PASS, with no existing test changed.

- [ ] **Step 8: Commit**

```bash
git add frontend
git commit -m "perf: poll every 10 seconds when nothing happens for 3 minutes (#273)"
```

---

### Task 3: Check the whole change

**Files:**
- Already changed: `CLAUDE.md`, both design documents, and this plan

- [ ] **Step 1: Run every unit test**

Run: `npm test`
Expected: all PASS.

- [ ] **Step 2: Run the browser tests**

Run: `npm run test:e2e`
Expected: all PASS. If Wrangler quits partway (#260), say so and run them again. Do not report that as a pass.

- [ ] **Step 3: Check the migration on a local database that already has scores**

Run: `npm run db:migrate:local`
Expected: `0006_score_events_date_indexes.sql` is applied without errors.

- [ ] **Step 4: Report the measured rows per poll**

Give the numbers from `pollReads.test.js`: 16 hands today with a short history, the same with 500 older hands, and with a second game. Correct the design document if they differ from its "about 130".

- [ ] **Step 5: Commit the documents**

```bash
git add CLAUDE.md docs
git commit -m "docs: design and plan for fewer database reads per poll (#273)"
```

## Changes after the review

- A waiting game does not slow down, and a misdeal counts as waiting for another person. Otherwise a slow page could miss the chance to crack when the next hand starts.
- The exception for cracking ends after 10 minutes (600,000 ms) without a change or a touch, so an abandoned game does not keep polling at the normal rate.
- The query for recent rows has no upper limit. Only the day score stops at the end of the day.
- A test on the real game screen covers the exception, so it fails if the exception is not passed to the hook.

## After the merge (each step needs its own go-ahead)

1. Run the migration on production, then deploy.
2. After an evening of play, check `wrangler d1 insights` for an average of 150 rows per poll or less, and post the result on #273.
3. Add a note to #257 that `awaitsCrackChance` can be removed once the server holds the first card.
