# UI Redesign: Design

**Date:** 2026-12-29
**Issue:** [#220](https://github.com/andynumber2/sheepshead/issues/220). Also closes [#39](https://github.com/andynumber2/sheepshead/issues/39), [#72](https://github.com/andynumber2/sheepshead/issues/72), [#75](https://github.com/andynumber2/sheepshead/issues/75), [#117](https://github.com/andynumber2/sheepshead/issues/117), [#234](https://github.com/andynumber2/sheepshead/issues/234).
**Status:** approved on 2026-12-29. More small changes are expected once it can be played live
**Mock-up of the table:** https://claude.ai/artifact/ScEUqjNpEww4T1hcamxbtC (use "Show phone" and the desktop view)

Items marked **[decided]** were decided by the product owner. Items marked **[call]** were chosen while writing this, and are listed in the PM version so they can be overruled.

## 1. Intent

The current UI was built quickly. It breaks across screen sizes, moves things around during play, and cannot really be used on a phone. About half of players are expected on phones and half on desktop.

This project replaces every screen of the web app with one consistent design that works in a phone browser and on a desktop. It is a website, not an app store app.

### Principles

1. **Function over form. [decided]** Looks are welcome when they cost nothing in clarity.
2. **Only what is needed is on screen. [decided]** On a phone, something stays on the table only if a player needs it to make the next play or understand the last one. Everything else is behind the menu.
3. **The look-away test. [decided]** A player who looks away for 10 seconds can look back and tell what happened from the table alone. The play history is a record, never the way to follow the game.
4. **Nothing moves during play. [decided]** With the window left alone, no element changes size or position because of what happens in the game. Resizing the window may change the layout.
5. **Players sit in their real order around the table. [decided]**

### Goals

- Every existing capability is still available, in a sensible place.
- Phone and desktop are equals. Desktop has its own layout, not a stretched phone.
- Game options are grouped, and house rules are explained somewhere readable.
- The screens hold no game rules, so a future native app can reuse the server, `shared/`, and the design values.

### Non-goals

- Native or installable app, offline play.
- Changing game rules, bot strategy, scoring, or how turns work.
- Light and dark themes, animation beyond a short card movement, sound.

### Anti-goals

- A design that looks better but takes longer to read.
- Buttons on the phone table "in case someone needs them".
- One-tap card play. **[decided]** It was tried in the mock-up and rejected.

## 2. Approaches considered

**Table layout** (all three were built and played):

| Option | Trade-off | Outcome |
|---|---|---|
| A. Players in a row across the top | Largest cards, but loses the order of the table | Rejected |
| B. Round table | Players are where you expect; needs care with space on phones | **Chosen** |
| C. Cards in play order | Clearest record of a trick, but seats move every trick | Rejected |

**How to build it:**

| Option | Trade-off | Outcome |
|---|---|---|
| Restyle the existing screens | Least work, but `GamePage.jsx` mixes layout with bot timers and turn logic, so layout problems return | Rejected |
| Replace the screens, keep the server, shared rules, and the game-state hook | One large change, with existing behavior tests as the safety net | **Picked [call]** |
| Run old and new side by side behind a switch | Safer rollout, but twice the upkeep for a game that is not public yet | Rejected |

## 3. Visual foundation

Taken from version B of the mock-up.

- **Color:** dark green surround, lighter green table, near-black green for panels and name plates, white text. Yellow has one job: whose turn it is, on the name and the info line. It is never a button. **[decided after playing it]** The main button on a screen is white, and yellow does not mark the winning card. Red is only for red suits and for errors.
- **Contrast:** all text meets WCAG AA. Suits always appear on a white card or tile, never on green. This resolves #39.
- **Type:** Inter, served from our own site, for text and numbers. The zero must be plain, with no slash or dot. **[decided]** Nothing is smaller than 13px.
- **Card faces:** the existing card art **[decided]**. In small places (test-mode hands, card lists) use a plain tile with a large rank and suit, because the art cannot be read at that size. The current images are far larger than needed, so ship resized copies that stay sharp on high-density screens, and load them before the first hand so cards never appear blank.
- **Touch targets:** at least 44px, except cards in the hand, which are larger.
- **Design values** (colors, spacing, type sizes, card proportions) live in one place and are used everywhere. No one-off inline styles.
- Pico CSS is removed. No other component library replaces it. **[call]**
- Motion is limited to a card arriving on the table, and is off when the device asks for reduced motion.

### Screen sizes

- **Phone layout:** below 800px wide. On tablets in this range the content is centered with a maximum width. **[call]**
- **Desktop layout:** 800px and wider: table on the left, side panel on the right.
- **Phone held sideways:** a short notice asks the player to turn the phone upright. The game continues behind it. **[call]** A real sideways layout may be added later. The table and hand must therefore take their size from the space they are given, so it can be added as a third layout. **[decided]**
- The layout fits the visible part of the browser window, including when a phone browser shows or hides its bars. The table never needs scrolling on the sizes in section 11.

## 4. The game table

### 4.1 Layout

Phone, top to bottom:

```
+--------------------------------+
| Called: A♣     Trick 3 of 6  ☰ |  top bar
|        Oliver      Sam         |
|         [Q♦]       [8♦]        |
|  Emma                  Kim     |  table (oval)
|  [9♦]       You        [J♥]    |
|            Picker              |
|             [Q♣]    Last trick |
|   You take it with Q♣, 8 pts   |  status line
|    [Q♣] [Q♥] [J♦] [A♦]         |
|    [7♣] [10♠] [K♠] [9♥]        |  your hand, two rows
+--------------------------------+
```

- **Table:** an oval that stretches to fit the space left on the screen **[decided]**. It is taller on tall phones and wider on short ones. All five players stay on it at every size.
- **Your hand on a phone:** two rows, no overlap **[decided]**. Six cards show as three and three, eight cards as four and four. Cards are the same size for six and eight. This resolves #117.
- **Your hand on desktop:** one row, no overlap, room for eight.
- **Played cards keep their slot.** When a card leaves the hand, the others do not slide over. The hand is re-sorted only when it changes as a whole: after picking up the blind and after burying.
- **No face-down cards for other players. [decided]**
- **Desktop side panel, always visible:** last trick, scores (this game, today, lifetime), and the game options. The other menu items are behind the menu button. In test mode the test controls take the place of the options, which stay reachable in the menu.

### 4.2 Seats

Each seat has a name plate, a score, one line of marks, and a place for the card played.

- You are always at the bottom (`seat-bottom`). The other players follow clockwise in seat order.
- **Scores next to the name [decided]:** today's score on phones, today's and lifetime on desktop. Labels are "Today" and "Lifetime". The word "Day" is not used as a score label anywhere in the app, including the account table.
- **Marks show everything that applies at once [decided]:** Picker or Alone, Partner, Passed (during picking), Dealer, Admin. Each has its own color. Words are used whenever they fit. On a phone, a seat with three or more marks shortens Dealer to "D" and Admin to a star. A declared blitz is marked at the picker's seat, as today.
- **Partner is shown to others only when the existing Partner Visibility option allows it** and the partner has been revealed. The partner always sees their own role. The mock-up ignored this option; the real table must not.
- The plate of the player whose turn it is turns yellow.
- While players pick or pass, the blind lies face down in the middle of the table, two cards. It is gone once someone picks it up. **[decided after playing it]**
- **Bots have a shaded name plate instead of a BOT mark. [decided]** This includes a seat run by a stand-in bot. On a bot's turn the plate turns yellow like anyone else's and keeps a border in the bot color. Hovering over the plate with a mouse shows "Bot player", and screen readers say the same. Phones cannot hover, so the scores list also writes "(bot)" after the name.
- An absent player is marked too. Each mark has a text label for screen readers.
- Long usernames are cut with an ellipsis. The full name appears in the scores list.

### 4.3 Top bar

- Left: what was called ("Called: A♣"), who plays alone ("Emma is alone", "You are alone"), or "Leaster". The called card is larger than the text beside it. **[decided after playing it]**
- Middle: trick number, or the phase before play starts.
- Stakes: a single "×N" marker when anything has raised them (doubler, crack, recrack, blitz). Tapping it lists why. Its space is reserved at all times. **[call]**
- Right: the menu.

### 4.4 Status line

One line with a fixed height between the table and the hand. It always says what is happening, and turns yellow when the player must act. Examples are in section 10. It replaces the "Waiting for others to play" box that appeared and disappeared (#72).

### 4.5 Playing a card

- Tap a card to lift it. Tap it again to play it. Tap another card to switch. **[decided]**
- On desktop a click works the same way. With a keyboard, Enter or Space lifts and then plays.
- Cards that cannot legally be played are dimmed and do nothing.
- A lifted card is put back if the turn or phase changes.
- While the play is being sent, no other card can be played. If it fails, the card returns to the hand and the status line says why.
- The last card of a hand still plays itself, as today.

### 4.6 Following the trick

- Each card lands in front of the player who played it.
- Nothing marks the card that is currently winning: players work that out themselves, and the status line names the winner when the trick ends. **[decided after playing it]** In the last trick the winner's card has a "Winning" tag. In the hand recap and the replay the winning card has a white outline, and the under card is face up with an "Under" label.
- A finished trick stays on the table for about 1.7 seconds (1 second today), with the status line naming the winner, the winning card, and the points in the trick. **[call]** The time is an untested first guess kept as a single value, to be tuned once it has been played live. Cards from the next trick wait until it clears.
- **Last trick:** a fixed-size button on the phone table always shows who won the last trick and its points, for example "Last: Emma, 26", and opens the full trick. On desktop it is always in the side panel. It shows the five cards in play order, who played each, who led and with what, and who won. The picker is marked, and so is the partner if the option is on and they were revealed by the end of that trick.
- When a trick is won by someone and a new one starts, the status line keeps the result in view, for example "You took 36 points. Your lead".

### 4.7 Decisions before play

These appear in the lower middle of the table, where cards will later land, so nothing is covered and nothing moves.

- **Pick or pass:** "Pass" and "Pick", with "Pick the blind?" in the status line. Any blitz the player holds appears as an extra button. Players who passed are marked at their seat. The current stakes are visible.
- **Bury:** tap two cards in the hand to lift them. The prompt shows how many are chosen and their points. The bury button names the two cards.
- **Call:** large white tiles with rank and suit, for the cards that may be called. The same layout serves ace, ten, and king calls, with one line of explanation when the picker must call a ten or king.
- **Under call:** offered only when no normal call exists, as today. It uses the current app's wording **[decided]**, and each ace button reads "Under" below the ace, for example "A♣ Under". "Under" is the name of the call. It does not mean placing one card beneath another. After choosing the suit, the player lifts one card from the hand and confirms, with a way back. The placed under card shows the normal card back art, with no text on it **[decided]**, at the end of the picker's hand and is played the same way as any other card.
- **Go alone:** a button beside the call tiles, with a second step to confirm.
- **Crack and recrack:** before the first card, a player who may crack or recrack sees the button. For a player who may crack, the status line turns yellow and asks, with what the picker did: "Emma picked with a Black Blitz and called A♣. Crack?" **[decided after playing it]** Nothing waits for the answer; that is #257. Who may do so does not change. This fixes a bug: a picker or partner who leads the first trick can recrack on the server, but today the screen hides the button because it is their turn to play. They may recrack first or simply play a card.
- **Bot suggestion:** when the player has turned it on, the suggested card or button gets a labelled mark that is clearly different from the "your turn" marks.

### 4.8 End of a hand

**Problem today:** the next hand is dealt in the same moment the last one ends. The result is only a change in score numbers and a line in the play history. That fails the look-away test.

**New behavior [call]:**

1. After the final trick has been shown, a result panel covers the table area: who won and with how many points, what multiplied the stakes, and each player's score change. A "See the whole hand" button opens the recap.
2. The panel stays until the player taps "Next hand". It never closes by itself, so it is still there after looking away.
3. The server has already dealt the next hand, and other players are not held up. The new hand may move on behind the panel. If it becomes this player's turn, the panel says so on its button, for example "Next hand: your turn".
4. While a player has the panel open, their own browser does not trigger bot card plays. In a game with one human, card play therefore waits for them. Bots still pick or pass on the server as today.
5. A player who opens or reloads the game in the middle of a hand does not see the previous result.
6. If another hand finishes while the panel is open (possible for spectators and for players a bot is covering), the panel switches to the newest result and says how many earlier hands were missed, with a link to hand history. **[call]**
7. Doublers and misdeals have no result, and never replace one that is still open. A Doubler has its own announcement, below.

**Data:** the panel uses the existing hand recap endpoint, which any signed-in viewer can already read once a hand is finished. That response lacks the team points, the winner, the reasons the stakes were raised, and Schwanzer points. These are added to it. The stored deal and actions already contain what is needed, so no database change is required. The screen must not work them out from the text of the game log.

No-pick results use the same panel for a Schwanzer (including each player's Schwanzer points). It starts with "Everyone passed". **[decided after playing it]** A Doubler and a Leaster are announced in a panel over the table that waits for the player: "Everyone passed", then "The next hand is a doubler: stakes ×N" or "Leaster: fewest points wins". During a Doubler the old cards stay in the hand until the player taps "Next hand", so the new ones are not mistaken for them. If a result is still open, the announcement follows it. A Leaster ends with the panel naming the winner.

### 4.9 Misdeal

All five hands and the blind are shown face up, with the misdealt hand marked, the countdown, and then "Deal again". On a phone the hands are rows of plain card tiles, one row per player, so they fit without scrolling. Who may press the button does not change.

### 4.10 The menu

A sheet from the bottom on phones, a panel on desktop. At the top is the game's name with its game, hand, and trick number, to quote when reporting a problem. **[decided after playing it]** Then, in this order:

1. Game options, listed directly in the menu with their current values. **[decided]** The game admin taps one to change it, then "Done" or "Cancel". Nothing is sent until "Done", as today. Other players see the values only.
2. Scores in three labelled columns: this game, today, lifetime. A bot's name is followed by "(bot)". **[decided]** The desktop side panel shows the same list.
3. Hand history, for this game only. At the top is what has happened in the current hand besides card plays (passes, blitz, crack, calls, bots taking over), which is what today's play history shows. Playing the under card is not listed, like any other card play. **[decided]** Below it are the finished hands, newest first, each with a one-line result. Doublers and misdeals are listed as one line too. Opening a hand shows its recap.
4. Rules: opens the rules page.
5. My settings: bot suggestion on or off.
6. Leave after this hand / Stay after this hand.
7. Leave now.
8. Admin (game admin only): make admin, remove or keep a bot after the hand, end game.

"Back to the table" is always visible. Opening the menu never stops the game.

**Things that must not hide in the menu,** because they need attention: "A bot is playing for you", with a "Take my seat back" button beside it, replaces the status line. The button is not on the table, because the bot's cards land there. "Replace <name> with bot" appears at the absent player's seat when the server allows it, and in the menu. **[call]**

### 4.11 Hand history, recap, and rules open over the table

They open on top of the game, not in a new tab or page. **[call]** Reason: a player who leaves the game page stops reporting that they are present, and after two minutes others can replace them with a bot. Direct links to recaps keep working as full pages.

### 4.12 Test mode

Same capabilities as today: see every hand, play for any player, undo a card or a trick.

- **Desktop:** each bot's hand is shown at its seat as plain card tiles and is played from there. The admin's own hand stays at the bottom.
- **Phone:** the hand at the bottom becomes the hand of whoever's turn it is, with a label. All hands are listed in the menu.
- Picking, burying, and calling for a bot use the normal prompts, labelled with the bot's name.

This is an admin tool. It should work and be readable. It does not need polish. **[decided]**

## 5. Watching a game

Implements the view in #234 and the read-only part of #75.

- A spectator sees the same table with all five seats, names, marks, turns, played cards, last trick, and scores. Seat 0 is at the bottom and does not change.
- No hand is shown for anyone, except during a misdeal, when the rules turn every hand face up for the whole table. The hand area shows "You are watching" and a button back to the lobby. That area is where a later "Sit down" action can go.
- No decision or admin control is shown, except for a site admin's existing right to end a game from the lobby.
- The end-of-hand result panel appears for spectators too.
- A player who chose Leave now and returns to watch gets this view.
- If the game pauses or ends, the spectator is told so and offered the way back to the lobby.
- The server already hides other players' hands from spectators. This must be covered by a test. Two known exceptions stay as they are: a site admin sees all hands in a test game, and a player who chose Leave now still receives their own cards until the hand ends, which the screen does not show.

**Kept possible, not built:** spectators taking an open seat, a spectator limit, and six players with the dealer sitting out. The table must therefore take its five seats and its viewer as separate inputs, and must not assume that everyone in the game holds a seat.

## 6. Lobby

- **Your game first:** if the player is seated in a game, a clear "Rejoin" card is at the top. If a bot took their seat, it says so and offers "Take it back".
- **Games list:** each card shows the game name, who created it, players out of five, whether it is open or in progress, and only the options that differ from the defaults, for example "Leasters, Johnny Blitz". One main action per card: Join, Rejoin, Watch, or Full. A disabled action says why in visible text, not in a tooltip, because phones have no hover.
- **New game:** opens its own panel with a name and one line summarizing the options. A player can press Create without touching an option. Test mode is shown to site admins only.
- **Site admin:** "End" on any game, behind the card's own small menu.
- **Account:** username, site admin link for admins, and sign out are in a menu at the top right. The build number is at the bottom of that menu.
- Loading, empty, and failed-to-load states each have their own message. The failed state has a retry.

## 7. Waiting room

- The same oval table with taken and open seats, so players see where they sit.
- Below it: the options summary, "Game options", and for the game admin "Fill with bots" and "End game". Everyone has "Leave game" and "Back to lobby".
- If a hand has just finished, its result panel is shown first, then stays reachable as "Last hand".
- Starting works as today: the game begins when all five seats are taken.
- Someone who is not in the game is sent back to the lobby today without explanation. They see a message and a button to the lobby instead. The same applies to a spectator when the game pauses.

## 8. Game options and house rules

When creating a game, options are grouped so most people never open the second group. **[decided]** In the in-game menu and side panel, all six are listed without grouping, so they can be read at a glance.

| Group | Options | Shown |
|---|---|---|
| Basics | When everyone passes: Doublers, Leasters, or Schwanzers. Show who the partner is once revealed: yes or no | Always |
| House rules | Double on the bump, Johnny Blitz, Misdeal, Brent rule | Closed by default, with a count of changes from the defaults |

- Every option has a plain one-line description and a link to its full explanation.
- Defaults do not change. "Reset to defaults" is available to whoever can edit.
- Who can edit, and that changes apply from the next hand, stay the same. Players who are not the game admin see the same screen read-only.
- Bot suggestion is personal, not a game option, so it moves to "My settings".

**House rules glossary [decision requested]:** one "Rules" page inside the app. **[call]** It has a short summary of the game, then one entry per option with an example, then the scoring table. Each option links to its entry. It opens over the table during a game and has its own address outside one. Its content follows `docs/RULES.md`. Double on the bump is missing from `docs/RULES.md` and is added there as part of this work.

## 9. Other screens

- **Sign in and register:** one centered form in the new style. Space is left above the form for "Continue with Google" (#118), but no button is shown until it works. Messages stay next to the field they are about.
- **Hand recap:** same content as today (result, picker, called card, partner, blind, buried cards, all six tricks, scores). On a phone each trick is a row of five small tiles in play order with the winner marked, so the page never scrolls sideways. On desktop it stays a table.
- **Step-through replay:** the same oval table as the game, with the controls below: start, back, step, next trick, end, auto, speed, and the scrubber. All hands are plain tiles. The engine-state panel is kept but closed by default. The empty "Bot inference" box is removed until #125 fills it. **[call]**
- **Game over:** final scores for the game, the last hand's result, and a way back to the lobby.
- **Site admin pages:** the same functions in the new style. On a phone the account table becomes one card per account. No other design effort goes here. **[call]**

## 10. Messages, errors, and wording

- Browser pop-up confirmations become panels inside the page, with the action named on the button.
- An error never replaces the whole table, as it does today. Failed actions show in the status line. If the connection drops, the status line says so, the table stays visible, and it recovers by itself.
- "Game not found" and "This game has ended" have their own messages.
- All wording lives in one place, so it can be changed without touching the screens. The mock-up wording is not final, so the PM version lists every phrase for editing. **[decided]**

## 11. How it is built

### Parts

- **Game control:** everything `GamePage.jsx` does today that is not layout: whose turn it is, which cards are legal, sending actions, last-card auto-play, bot timers, holding a finished trick, the result panel, and handling departures. It is separated first, with today's behavior and tests unchanged, before any screen is replaced.
- **Table:** draws five seats, the trick, and a hand from the values it is given. The live game, spectating, the waiting room, and the replay all use this one table.
- **Common pieces:** button, panel, sheet, card, card tile, name plate, status line, form field.
- **Screens:** each uses the parts above.

The game-state hook keeps its current contract (`game`, `loading`, `error`, `refresh`), because #149 will replace what is behind it.

### Server

No database change and no change to game rules. Two additions are expected:

1. The hand recap response gains the result details listed in section 4.8.
2. A new read-only endpoint lists a game's finished hands with a one-line result each, for hand history. Without it, the menu would have to request every hand separately.

Nothing is removed from or changed in existing responses. Both additions are useful to a future mobile app. Any further server change must also be additive, listed in the PR, and explained.

### Order of work

1. Separate game control from layout.
2. Test setup: any game state can be opened directly for screenshots.
3. Design values and common pieces.
4. Table, then decisions, result panel, menu, misdeal, test mode.
5. Spectating and waiting room.
6. Lobby, options, rules page.
7. Recap and replay, sign in, admin pages.
8. Remove the old screens, styles, and Pico CSS.

### Testing

- Existing behavior tests keep passing. A test may be rewritten when the wording or structure it looks for has changed, never to accept different game behavior.
- New browser tests, run in CI:
  - **Screenshots** of every screen and every table state at 360x600, 375x667, 390x760, 430x840, 768x1024, 1024x700, 1280x800, and 1600x950.
  - **No movement:** play full hands and check that seats, status line, and hand slots stay in the same place and size.
  - **Nothing overflows or overlaps** at any of those sizes, including eight cards, long usernames, and three blitz buttons.
  - **Full flow** on a phone and a desktop size: sign in, create a game, fill with bots, play a hand, see the result, leave.
- Automated accessibility check on every screen, plus keyboard-only play of one hand.
- Table states to cover: picking (your turn, not your turn, with blitz), burying, all three call modes, under call, going alone, crack and recrack, playing (leading, following, dimmed cards), under card in hand, finished trick, final trick, result, Leaster, Schwanzer, Doubler, misdeal, paused, stand-in for you, stand-in for others, absent player, spectating, test mode, connection lost, game over.

## 12. Success criteria

1. A full hand can be played on a phone browser without scrolling, zooming, or opening the menu.
2. Nothing on the table moves or changes size during a hand, at every size in section 11.
3. After any 10-second pause, the table alone shows: whose turn it is, what was played in this trick, what was called, who won the last trick, and how the last hand ended if the player has not dismissed it.
4. Everything a player or admin can do today can still be done.
5. A new player can create a game without opening the options, and can read what any house rule means from the options screen.
6. All tests pass, and it has been played on a real phone and desktop before the merge.

## 13. Out of scope or deferred

| Item | Where it goes |
|---|---|
| Spectators taking an open seat, spectator limit, six players with the dealer sitting out | New issue in Multiplayer, split from #75 |
| Google sign-in, and whether local passwords stay | #118 |
| Choice of card deck style | New issue in Icebox |
| Game updates without polling | #149 |
| Bot reasoning display, inference in recap | #140, #125 |
| Rethinking bots and test games | #249 |
| Partner shown when deducible | #162 |

## 14. Future mobile app

- **Reusable:** design values, layouts, wording, `shared/` rules, and the API.
- **Not reusable in a fully native app:** the web screens themselves.
- **Known trade-off:** the 1.7 second trick hold, last-card auto-play, and bot card timers stay in the client, as today. A mobile app would need its own version until #149 moves them to the server. This design does not make that harder, but it does not fix it.

## 15. Left to the builder

File names and folder layout, styling technique, exact spacing, the browser test tool, how test states are set up, and the wording of screen reader labels.

## 16. Handoff notes

**State:** the design is approved. No build plan exists and no app code has changed.

**How to run this:**

- The plan is written next, then the whole thing is built unattended and ends in one PR, with no design questions along the way. Make small calls, and list them in the PR.
- The wording in the PM version has been reviewed. Do not reword it or widen a wording change beyond what was asked for. Get approval for new text before building it in.
- The result is played on a real phone and desktop before any merge.

**The mock-up** is throwaway and is the visual reference, not code to build on.

- Page: `mockups/index.html`. The online copy is linked at the top of this document. Version B with the oval table is the approved one. Code for A, C, the single-row hand, and the circle is leftover.
- Checks: `node mockups/check.mjs b <part>`, where the part is `screens`, `play1`, `play2`, or `extra`. The four parts can run at the same time. It uses a local Playwright browser copy.
- The card images it uses are not committed. They are `frontend/public/cards/*.png` scaled to 330px high into `mockups/cards/`.
- Remove `mockups/` before the PR.
- Where the mock-up and this document differ, this document wins. Known differences: the mock-up ignores the Partner Visibility option, has no blitz, crack, Leaster, or misdeal, and has a simplified bot.

**Waiting for a go-ahead, not part of the build:**

- GitHub cleanup: record the definition of #72 (nothing moves during play, window resizing may change the layout) and drop its "more info needed" label; correct the problem statement of #118; combine #75 and #234; move the #75 extras to a new Multiplayer issue; update the stale scope list in #220 (#116 and #137 are done); open an Icebox issue for deck styles.
- Security: the server sends the partner's identity to the picker's browser before the partner is revealed (`getPlayerView` in `shared/gameEngine.js`). The screen does not show it. Belongs in #238.
- The card art came from another site and needs replacing or licensing before public release.
