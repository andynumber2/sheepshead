# UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace every screen of the web app with the approved phone and desktop design, without changing game rules, scoring, bots, or turns.

**Architecture:** Game logic leaves `GamePage.jsx` for hooks and pure functions in `frontend/src/game/`. One `Table` component draws five seats from values it is given, and the live game, spectating, the waiting room, and the replay all use it. Design values live in `tokens.css`, wording in `wording.js`. The server gains result details in the recap response and one read-only list endpoint.

**Tech Stack:** React 18, Vite, plain CSS with container queries, Cloudflare Pages Functions, D1, vitest, Playwright 1.65.0, axe.

**Spec:** `docs/superpowers/specs/2026-12-29-ui-redesign-design.md`. It wins over this plan and over the mock-up.

## Global Constraints

- No database change. No change to game rules, bot strategy, scoring, or turns. Server changes are additive only.
- The screens hold no game rules. Rules come from `shared/` or the server.
- Nothing is smaller than 13px. Touch targets are at least 44px. All text meets WCAG AA.
- Yellow means only "this needs you" or "this is winning". Red is only for red suits and errors.
- Suits always sit on a white card or tile.
- Phone layout below 800px wide, desktop layout at 800px and wider.
- Nothing on the table changes size or position because of what happens in the game.
- All wording is in `frontend/src/lib/wording.js`. The text is Andy's approved text, verbatim. A phrase nobody approved is marked `// NEW` there and listed in the PR.
- No inline styles except values that are computed (a percentage width). No Pico CSS at the end. No em dashes. No nested ternaries, few ternaries.
- `useGameState` keeps its contract: `game`, `loading`, `error`, `refresh`.
- The day score label is "Today" everywhere. Never "Day".
- Screen sizes for browser tests: 360x600, 375x667, 390x760, 430x840, 768x1024, 1024x700, 1280x800, 1600x950.

## Review Focus

- A poll that arrives while a card is lifted or a bury is half chosen: selection is dropped only when the turn or phase changed. Test in Task 6.
- Two hands finishing between two polls, or while the panel is open: the newest result shows and the others are counted. Test in Task 7.
- The recap request failing right after a hand ends: the table carries on with the new hand and never sticks. Test in Task 7.
- A 32-character name with eight cards and three blitz buttons at 360x600: nothing overflows. Test in Task 8's browser tests.
- The picker's own browser receives the partner early: the seat is never marked. Test in Task 5.

---

### Task 1: Separate game control from layout

**Files:**
- Create: `frontend/src/game/turns.js`, `frontend/src/game/useGameControl.js`
- Modify: `frontend/src/pages/GamePage.jsx`
- Test: `frontend/src/game/turns.test.js`; `frontend/src/pages/GamePage.test.jsx` stays unedited

**Interfaces:**
- Produces: `currentTurnPlayer(state): string|null`, `legalCardIds(state, userId): string[]`, `withUnderCard(state, userId, hand): Card[]` from `turns.js`.
- Produces: `useGameControl({ gameId, user, onNavigate })` returning `{ game, error, refresh, settings, applySettings, busy, leaving, departure, displayedTrick, redealMessage, botSuggestion, showBotSuggestion, setShowBotSuggestion, isActingForBot, effectiveUserId, viewerId, myUserId, act(type, payload, actAs), send(type, payload, actAs), redeal(), control(type, payload), fillWithBots(), leaveNow(), leaveGame(), endGame(), makeAdmin(userId) }`. `act` rejects on failure, `send` only warns.

- [ ] **Step 1:** Test `turns.js`: picking returns `pickOrder[pickIndex]`; burying and calling return the picker; playing returns the first player after the leader who has not played; misdeal and `null` return `null`; `withUnderCard` appends `UNDER_CARD` for the picker only while it is unplayed.
- [ ] **Step 2:** `npx vitest run src/game` in `frontend`. Expected: fails, module missing.
- [ ] **Step 3:** Move the logic. `window.confirm` stays in the page.
- [ ] **Step 4:** `npm test -w frontend`. Expected: every existing test passes with no test file edited.
- [ ] **Step 5:** Commit `refactor: separate game control from the game page layout`.

### Task 2: Result details and the list of finished hands

**Files:**
- Create: `shared/handResult.js`, `functions/api/recap/[gameId]/index.js`
- Modify: `shared/recapDigest.js`, `functions/api/recap/[gameId]/[handNumber].js`, `frontend/src/lib/api.js`
- Test: `shared/handResult.test.js`, `tests/functions/recap.test.js`, `tests/functions/seats.test.js`

**Interfaces:**
- Produces: `buildHandResult({ variant, actions, finalState, scores }): HandResult|null`, where `HandResult = { kind: 'normal'|'leaster'|'schwanzer', winnerIds: string[], loserIds: string[], points: number, pickerTeamWon: boolean|null, alone: boolean, stakes: { total: number, reasons: [{ kind: 'schneider'|'schwarz'|'doubler'|'crack'|'recrack'|'blitz'|'double_on_bump', times: number }] }, brentRule: boolean, schwanzerPoints: { [userId]: number }|null }`. `null` for `no_pick` and `misdeal`.
- Produces: `result` on the recap response; `GET /api/recap/:gameId` returning `{ hands: [{ handNumber, variant, completedAt, players: [{ userId, username }], result }] }`, newest first; `api.recap.listHands(gameId)`.

- [ ] **Step 1:** Tests. Picker team wins with 84 points and a crack: `winnerIds` are picker and partner, `points` 84, reason `crack ×2`. A loss names the opponents, with their points (120 minus the picker team's), and `double_on_bump ×2` when on. Recrack gives one `recrack ×4` reason and no `crack`. Schwarz gives `schwarz ×3` and no `schneider`. The product of the reasons equals the multiplier the engine used, across 200 random bot-played hands. Leaster names the engine's winner on a points tie. Schwanzer gives every player's points and the loser. Doubler and misdeal give `null`. The list endpoint returns newest first, skips the hand in progress, and needs a sign-in. A spectator's game response holds no visible card for any player.
- [ ] **Step 2:** Run. Expected: fail, module missing.
- [ ] **Step 3:** Build it from the replayed final state and the stored deal. Never read the log text. Reuse the engine's `resolveLeaster` and `resolveSchwanzer` on a copy.
- [ ] **Step 4:** `npx vitest run shared tests/functions/recap.test.js tests/functions/seats.test.js`. Expected: pass.
- [ ] **Step 5:** Commit `feat: add result details to the recap and a list of finished hands`.

### Task 3: Browser tests that open any game state

**Files:**
- Create: `e2e/playwright.config.js`, `e2e/support/states.js`, `e2e/support/mockApi.js`, `e2e/support/checks.js`, `e2e/screens.spec.js`
- Modify: `package.json`, `.github/workflows/test.yml`, `.gitignore`

**Interfaces:**
- Produces: `buildState(name): game response` for each table state in spec section 11, built with the real engine and `getPlayerView`; `mockApi(page, { user, game, games, digests })` returning `{ setGame(game), actions }`; `expectNoOverflow(page)`, `expectNoOverlap(page, selectors)`, `rects(page, selectors)`; `SIZES`.

- [ ] **Step 1:** Pin `@playwright/test` 1.65.0 and `@axe-core/playwright`. Add `npm run test:e2e`.
- [ ] **Step 2:** One test signs in through the mocked API and opens the lobby. Expected: passes on the old UI, which proves the setup.
- [ ] **Step 3:** CI gets a second job that installs Chromium and WebKit, runs the browser tests, and uploads screenshots with `retention-days: 7`.
- [ ] **Step 4:** Commit `test: add browser tests that open any game state`.

### Task 4: Design values and common pieces

**Files:**
- Create: `frontend/src/styles/tokens.css`, `frontend/src/styles/base.css`, `frontend/src/lib/wording.js`, `frontend/src/lib/cards.js`, `frontend/src/ui/{Button,Panel,Sheet,Confirm,CardFace,CardTile,NamePlate,StatusLine,Field}.jsx`, `frontend/src/ui/ui.css`, `scripts/resize-cards.mjs`, `frontend/public/cards/small/*.webp`
- Test: `frontend/src/lib/cards.test.js`, `frontend/src/lib/wording.test.js`, `frontend/src/ui/ui.test.jsx`

**Interfaces:**
- Produces: `cardLabel(id): string` ("10♠"), `isRedSuit(id): boolean`, `cardName(id): string` ("10 of spades"), `sortCards(cards)`, `preloadCards()`, `words` (strings and functions).
- Produces: `<Button kind="plain|primary|danger">`, `<Panel title onClose>`, `<Sheet title onClose closeLabel>` (focus trap, Escape closes), `<Confirm question action onConfirm onCancel busy>`, `<CardFace card lifted dimmed winning suggested onClick>`, `<CardTile id>`, `<NamePlate name bot turn>`, `<StatusLine text urgent error>`, `<Field label error hint>`.

- [ ] **Step 1:** Tests: labels and names for every suit; `UNDER_CARD` reads "Under card"; `Sheet` closes on Escape and returns focus; `Confirm` puts the action's name on the button; a dimmed card has `aria-disabled` and does not call `onClick`; a bot plate has the title "Bot player".
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3:** Build. Cards are resized to 420px high WebP, which stays sharp at 3x on a phone. Inter comes from `@fontsource-variable/inter`.
- [ ] **Step 4:** Run. Expected: pass.
- [ ] **Step 5:** Commit `feat: add design values, wording, and common pieces`.

### Task 5: The table

**Files:**
- Create: `frontend/src/table/{Table,Seat,Hand,TopBar,LastTrick,SidePanel}.jsx`, `frontend/src/table/table.css`, `frontend/src/game/tableModel.js`, `frontend/src/game/statusLine.js`, `frontend/src/game/handSlots.js`
- Test: `frontend/src/game/{tableModel,statusLine,handSlots}.test.js`, `frontend/src/table/Table.test.jsx`

**Interfaces:**
- Consumes: Tasks 1 and 4.
- Produces: `arrangeSeats(players, viewerId): (player|null)[5]`, viewer first, or seat 0 first with no viewer; `seatMarks(state, player, { viewerId, adminUserId }): [{ kind, label }]`; `stakesOf(state): { total, reasons }`; `winningPlay(trick)`; `calledText(state)`; `statusFor(context): { text, urgent, error }`; `nextSlots(previous, { handNumber, phase, cards }): { ids, ... }`.
- Produces: `<Table seats viewer trick marksFor center action>`, `<Hand slots lifted legalIds suggestedIds onTap>`.

- [ ] **Step 1:** Tests: seat order from any seat and with open seats; marks combine (Picker, Dealer, Admin together); Partner is marked only when `partnerRevealed` and `reveal_partner`, or at the viewer's own seat, and never at another seat for the picker before that; passed marks only while picking; the status phrases in the PM wording table; slots keep their place when a card leaves, come back after an undo, and re-sort after picking up and after burying.
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3:** Build from version B of the mock-up, with container queries.
- [ ] **Step 4:** Run. Expected: pass.
- [ ] **Step 5:** Commit `feat: add the round table`.

### Task 6: Playing a card and decisions before play

**Files:**
- Create: `frontend/src/table/Decision.jsx`, `frontend/src/game/useSelection.js`, `frontend/src/game/decisions.js`, `frontend/src/pages/game/ActiveGame.jsx`
- Modify: `frontend/src/pages/GamePage.jsx`, `frontend/src/pages/GamePage.test.jsx`
- Test: `frontend/src/game/{decisions,useSelection}.test.js*`, `frontend/src/table/Decision.test.jsx`

**Interfaces:**
- Produces: `callChoices(state, hand): { mode, suits, underSuits }`, `crackChoice(state, userId): 'crack'|'recrack'|null`, `useSelection({ resetKey, limit }): { lifted, tap(id), clear() }`.

- [ ] **Step 1:** Tests: first tap lifts, second plays, another card switches; Enter and Space do the same; a poll with the same turn keeps the lifted card and a new turn drops it; a failed play returns the card and shows the server's message; while a play is in flight nothing else can be played; bury names both cards and their points; all three call modes; under only with no normal call, with a way back; alone needs a second step; a picker who leads the first trick sees Recrack and can still play; every blitz held is a button.
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3:** Build, and swap the active game over to the new table. Rewrite tests only where they look for old wording or structure.
- [ ] **Step 4:** `npm test -w frontend`. Expected: pass.
- [ ] **Step 5:** Commit `feat: play cards and make decisions on the new table`.

### Task 7: Holding a trick and the result panel

**Files:**
- Create: `frontend/src/game/useTableFlow.js`, `frontend/src/game/resultText.js`, `frontend/src/table/ResultPanel.jsx`
- Modify: `frontend/src/game/useGameControl.js`, `frontend/src/pages/game/ActiveGame.jsx`
- Test: `frontend/src/game/{useTableFlow,resultText}.test.js*`, `frontend/src/table/ResultPanel.test.jsx`

**Interfaces:**
- Consumes: `result` from Task 2.
- Produces: `TRICK_HOLD_MS = 1700`; `useTableFlow(game): { shownGame, trick, hold: { winnerId, cardId, points }|null, result: { digest, missed }|null, paused, closeResult() }`; `resultHeadline(result, players, viewerId)`, `stakeLines(result)`, `historyLine(hand, viewerId)`, `schwanzerRanking(result, players, viewerId)`.

- [ ] **Step 1:** Tests: a finished trick shows for 1700 ms; the final trick shows, then the panel; opening the game mid-hand shows no result; the panel stays until closed; its button reads "Next hand: your turn" on the player's turn; no `bot_play` is sent while it is open or a trick is held; a second finished hand replaces the result and counts one missed; Doublers and misdeals never open or replace it; a failed recap request lets the table move on; a Schwanzer lists everyone's points, highest first.
- [ ] **Step 2:** Run. Expected: fail. **Step 3:** Build. **Step 4:** Run. Expected: pass.
- [ ] **Step 5:** Commit `feat: hold finished tricks and show a result panel`.

### Task 8: Menu, side panel, history, misdeal, stand-ins, test mode

**Files:**
- Create: `frontend/src/pages/game/{GameMenu,ScoresList,HandHistory,MisdealTable,TestControls}.jsx`, `frontend/src/options/OptionList.jsx`, `frontend/src/options/optionInfo.js`, `e2e/table.spec.js`
- Test: matching `*.test.jsx`

**Interfaces:**
- Produces: `OPTIONS: [{ key, group: 'basics'|'house', name, values: [{ value, label }], describe, ruleId, defaultValue }]`, `changedFromDefaults(settings): OPTIONS[]`, `<OptionList settings canEdit onSave>`.

- [ ] **Step 1:** Unit tests: menu order per spec 4.10; options send one PATCH on Done and nothing before; non-admins see values only; scores show "(bot)"; history shows this hand's events without card plays or under card plays; stand-in takes over the status line and decision area; Replace button at the absent seat; misdeal rows, countdown, and Deal again; test mode acts for any seat and undoes a card or a trick.
- [ ] **Step 2:** Browser tests at all eight sizes for every table state: screenshot, no overflow, no overlap, no movement through a full hand, axe, keyboard-only hand.
- [ ] **Step 3:** Run. Expected: fail. **Step 4:** Build. **Step 5:** Run. Expected: pass.
- [ ] **Step 6:** Commit `feat: add the game menu, side panel, misdeal, and test mode`.

### Task 9: Spectating and the waiting room

**Files:**
- Create: `frontend/src/pages/game/{WaitingRoom,GameOver,Notice}.jsx`
- Modify: `frontend/src/pages/GamePage.jsx`
- Test: `frontend/src/pages/GamePage.test.jsx`, `e2e/screens.spec.js`

- [ ] **Step 1:** Tests: a spectator sees five seats with seat 0 at the bottom, "You are watching", no hand, and no controls; a player who chose Leave now gets the same; a paused game tells spectators so; someone not in a waiting game sees a message instead of a redirect; the waiting room shows open seats; the result comes first, then "Last hand"; 404 shows "Game not found"; a finished game shows its own message.
- [ ] **Step 2:** Run. Expected: fail. **Step 3:** Build. **Step 4:** Run. Expected: pass.
- [ ] **Step 5:** Commit `feat: add spectating and the new waiting room`.

### Task 10: Lobby, options, and the rules page

**Files:**
- Create: `frontend/src/pages/RulesPage.jsx`, `frontend/src/rules/RulesContent.jsx`, `frontend/src/options/OptionForm.jsx`, `frontend/src/pages/lobby/{GameCard,NewGame,AccountMenu}.jsx`
- Modify: `frontend/src/pages/LobbyPage.jsx`, `frontend/src/App.jsx`, `docs/RULES.md`
- Test: `LobbyPage.test.jsx`, `App.test.jsx`, `OptionForm.test.jsx`, `RulesPage.test.jsx`

- [ ] **Step 1:** Tests: Rejoin first; "Take it back" for a replaced seat; one main action per card; the reason a Join is unavailable is visible text; only changed options are listed; Create works without opening options; house rules are closed with a count of changes; Reset to defaults; test mode only for site admins; loading, empty, and failed states with retry; `#/rules` and `#/rules/<id>` open the page; every option has an entry.
- [ ] **Step 2:** Run. Expected: fail. **Step 3:** Build. **Step 4:** Run. Expected: pass.
- [ ] **Step 5:** Commit `feat: add the new lobby, grouped options, and a rules page`.

### Task 11: Recap, replay, sign in, and site admin pages

**Files:**
- Modify: `frontend/src/components/recap/*`, `frontend/src/pages/{DetailedReplayPage,RecapPage,LoginPage,RegisterPage,AdminPanelPage,AccountManagementPage}.jsx`
- Test: `RecapPage.test.jsx`, `DetailedReplayPage.test.jsx`, new `LoginPage.test.jsx`, `AccountManagementPage.test.jsx`

- [ ] **Step 1:** Tests: recap names the server's winner; a Schwanzer lists everyone's points; tricks are rows of tiles on a phone and a table on desktop; the replay uses `Table`, hides engine state until opened, and has no bot inference box; confirmations are panels in the page; the account table's score label is "Today"; field errors sit next to their field.
- [ ] **Step 2:** Run. Expected: fail. **Step 3:** Build. **Step 4:** Run. Expected: pass.
- [ ] **Step 5:** Commit `feat: restyle the recap, replay, sign in, and admin pages`.

### Task 12: Remove the old UI

**Files:**
- Delete: unused `frontend/src/components/*`, `frontend/src/index.css`, `mockups/`, the full-size cards, `@picocss/pico`
- Modify: `CLAUDE.md` (commands for the browser tests)

- [ ] **Step 1:** Delete, then search for leftovers: `pico`, `window.confirm`, `alert(`, `target="_blank"`, `style={{`. Expected: only computed values remain.
- [ ] **Step 2:** `npm test`, `npm run build`, `npm run test:e2e`. Expected: pass.
- [ ] **Step 3:** Commit `chore: remove the old UI, Pico CSS, and the mock-up`.

### Task 13: Full flow, review, and PR

**Files:**
- Create: `e2e/flow.spec.js`

- [ ] **Step 1:** Against the real local server, on a phone and a desktop size: register, create a game, fill with bots, play a hand, see the result, leave.
- [ ] **Step 2:** Compare every line of spec sections 4 to 10 and 12 with the build.
- [ ] **Step 3:** Fresh whole-branch review. Fix what matters, test first.
- [ ] **Step 4:** Push, open one PR that lists every call and every `// NEW` phrase, and confirm CI passes. Do not merge.
