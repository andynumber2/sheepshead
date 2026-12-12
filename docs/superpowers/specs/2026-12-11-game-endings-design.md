# Game Endings and Leaving: Design

Covers GitHub issues #153 (games have no terminal state), #76 (admins should be able to end games), #98 (leave game enhancements), #137 (transfer admin role), and #116 (Boot Idler). One design, because leaving, replacing, and ending share the same seat and status rules.

## Why

A night of play winds down in one of two ways today, and both break:

- **Everyone is done.** Some people click Leave, some close the tab, some leave the tab open. The game never ends and sits in the lobby forever (the "phantom game" in #76).
- **One person has to go.** With five humans, their seat empties and play freezes when the turn reaches it. With any bot seated, one person leaving ends the game for everyone. Either way the group has to start a new game, because nobody can fill the seat.

The goal: one person leaving should not stop the others, and a game should reach a real end when the group is done.

## How it works today (origin/main, a4d6e93)

- `games.status` is `waiting`, `active`, or `complete` (no CHECK constraint). `complete` is set only by `leave.js`.
- A game starts (hand 1, dealer seat 0) in three places: `join.js` when the 5th player joins, `fill-with-bots.js`, and the test-mode branch of `POST games` (`functions/api/games/index.js`).
- Hands deal forever. `finishHand` in `functions/api/_botHelpers.js` scores a hand and deals the next one in the same request (`nextDealer = (dealerSeat + 1) % 5`, `nextHandNumber = handNumber + 1`). The no-pick doubler redeal in `resolveNoPick` deals a new hand the same way.
- `leave.js` deletes the leaver's `game_players` row, then marks the game `complete` if nobody is left or any remaining player is a play bot. Its test-mode branch reads `game.is_test_mode`, which is not a column (it lives in `settings_json`), so that branch never runs.
- The browser drives bot moves: `GamePage.jsx` calls the `bot_play` action when the current player is a play bot (`bot_type = 'play'`). `processBotTurns` acts only for play bots.
- The Game Over screen (`GamePage.jsx`, `ScoreBoard`) lists only players still in `game_players`, so anyone who left is missing.
- The app has no chat. The "Play History" panel (`GameLog.jsx`) shows `state.log`, the engine's per-hand list of messages.
- `game_players.joined_at` exists. `games.created_by` is the game admin and never changes.

## Goals

1. A player can leave **after this hand** (a toggle they can undo) or **now** (with a confirmation).
2. When a player leaves now, or the table replaces an absent or idle player, a bot plays out the rest of that hand in their seat. A replaced player can take their seat back before the hand ends.
3. After a hand in which anyone left, the game pauses on the waiting screen with the open seat. The game admin fills it with a bot or waits for a human. Whoever left can rejoin there.
4. Games end: by the game admin, when the last human leaves, or after 2 hours with no activity.
5. When a game ends, the humans still at the table see a Game Over popup that lists everyone who played, with their game scores.
6. The game admin can hand the admin role to another human, and it passes on automatically when the admin leaves.
7. The game admin can remove a bot after the current hand, so a human can take its seat without ending the game.

## Non-goals and deferred

- **Spectator mode and a watching human taking a seat** (#75, milestone 3). The paused waiting screen is where that will plug in later.
- **Ending by target score or hand count** (suggested in #153). The group plays a session and stops when they stop.
- **A real indicator for "leaving after this hand."** A Play History line for now; the GUI redesign decides the final look.
- **Taking your seat back after the hand ends.** By then the seat is open and you rejoin from the waiting screen like anyone else.
- **Taking your seat back after Leave now.** That player said they were going.
- **A configurable idle timer** (an open question in #116). Fixed at 60 seconds.

## Anti-goals

- A human joining in the middle of a hand.
- Leaving mid-hand as a way to dodge a losing hand.
- A scheduled job or new server component just to end stale games.

## Approaches considered

How a bot plays out a hand for someone who left:

- **A. Stand-in on the leaver's seat (chosen).** The leaver's `game_players` row stays for the rest of the hand with a flag that says a bot is playing it. The leaver gets that hand's score, win or lose, so leaving can't dodge a loss. The seat never changes owner mid-hand, so recaps (`hand_players`), scoring, and partner tracking need no changes.
- **B. Swap in a real bot player mid-hand.** The bot would get the hand's score, letting a leaver dodge a loss, and the seat would change owner mid-hand, touching the recap snapshot and seat-keyed state. Rejected.

## The design

### New per-seat data (on `game_players`)

- `leave_after_hand`: 0 or 1.
- `stand_in`: empty, `left`, or `replaced`. Set means a bot plays this seat until the hand ends, after which the row is removed. `left` comes from Leave now; `replaced` comes from Replace with bot and is the only kind that can be taken back.
- `last_seen_at`: when this player's tab last checked in.

### 1. Leave after this hand

- Available to a human in an `active` game. A toggle: on and off as many times as they like until the hand ends.
- Turning it on adds a Play History line: "**{name} will leave the game after this hand.**" Turning it off adds: "**{name} will stay in the game.**" (The app has no chat; Play History is the closest thing. The line wording is fixed by Andy.)
- When the hand ends, the player is removed (see section 4).
- The player keeps playing their own cards for the rest of the hand.

### 2. Leave now

- Available to a human in an `active` game. The frontend asks for confirmation first ("Leave now? A bot will finish this hand for you, and its result counts toward your score." Wording fixed by Andy; keep it visually light, it is long for a dialog.).
- On confirm: the seat's `stand_in` becomes `left`, a Play History line says "{name} left. A bot will finish the hand.", and the leaver goes to the lobby.
- If this leaves no humans without a `stand_in` value at the table, the game ends immediately instead (section 6). The unfinished hand doesn't count. The same check runs after Replace with bot.
- The leaver may join or create another game right away. Seats with a `stand_in` value don't count toward the one-game-per-player rule. A replaced player who joins another game can no longer take their old seat back.
- In a `waiting` game, Leave works as it does today: the row is deleted at once. No confirmation needed, because no hand is in progress.

### 3. Replace with bot (absent or idle players)

- **Detecting an absent tab.** An open game tab already polls `GET /api/games/:id` every 2 seconds. On that request, if the caller is seated and their `last_seen_at` is empty or more than 30 seconds old, the server updates it. That is about 2 writes per human per minute, a few thousand rows over a long night.
- A seated human whose `last_seen_at` is more than **2 minutes** old is absent. Their tab is closed, or their device is asleep or offline. All three mean they are not playing.
- **Idle (#116, Boot Idler).** A seated human is idle when the game is waiting on a decision from them (pick or pass, bury, call, or play a card; cracking is optional, so nobody waits on it) and that decision has been pending for **60 seconds**. The pending time runs from the newest `hand_actions.created_at` for the hand. My call: every decision counts, not just playing a card, because a stall is a stall.
- Every other seated human sees a "**Replace {name} with bot**" button for each absent or idle human. Any one of them can press it. The server re-checks that the target is still absent or idle.
- Pressing it sets the seat's `stand_in` to `replaced`, adds a Play History line "{name} was replaced by a bot.", and the row is removed at hand end, the same as Leave now.
- **Taking the seat back.** While the hand is still in progress, a replaced player who opens the game sees "**Take my seat back**". Pressing it clears `stand_in`, adds "{name} is back." to Play History, and they play their remaining cards from wherever the bot left off. The game then does not pause at hand end for them. After the hand ends the seat is open, and they rejoin from the waiting screen if nobody has taken it.
- Bots and stand-in seats are never absent.
- `last_seen_at` is set when a player is seated (join, create), so a new seat starts as present. Rows that exist before the migration have it empty and count as present until their first check-in (my call: a migration can't know who is really there).
- **Mobile app note:** this relies on the client polling. A future mobile app that uses push instead of polling would need to send a check-in now and then. That is cheap to add and does not block anything here.

### 4. End of a hand

At every point that deals a new hand (`finishHand` and the `resolveNoPick` doubler redeal), before dealing:

1. Remove every `game_players` row with `leave_after_hand = 1` or a `stand_in` value.
2. If no humans remain, the game ends (section 6).
3. If anyone was removed and humans remain, do not deal. Set the game to `waiting`. The finished hand's scores stand.
4. Otherwise deal the next hand as today.

### 5. The paused game (waiting with history)

- It shows up in the lobby as `waiting` with fewer than 5 players, like a new game. Anyone can join it, including whoever just left.
- The game admin sees the usual waiting screen with Fill with bots. A human joins the lowest open seat, as today.
- **Restarting continues the game.** When the 5th seat fills (by join or by fill-with-bots), the game deals hand *N + 1*, where *N* is the last hand played, with the dealer one seat left of the last hand's dealer. It must not restart at hand 1, dealer seat 0: `hands` has UNIQUE(game_id, hand_number), and the game score keeps adding up all of this game's hands. The three start paths should share one start routine that handles both a new game and a paused one.
- Game scores carry over. Day and lifetime scores never depended on the game.

### 6. How a game ends

A game ends (status `complete`) in four cases. An unfinished hand never counts in any of them: its `completed_at` stays empty and it writes no scores, as today.

1. **The game admin presses End game.** Available in `active` and `waiting` games, with a confirmation. A site admin (`users.is_admin`) may also end any game, from the lobby. My call: this gives a site admin a direct fix for any stuck game (#76) without opening it.
2. **The last human leaves.** "Human" means a seated non-bot whose seat is not a stand-in. This covers leave now, a leave after hand taking effect, a Leave from a waiting game, and Replace with bot.
3. **No activity for 2 hours.** Activity is `games.updated_at`, which every committed move already touches (`commitGame`). Joining a waiting game must touch it too. Polling and `last_seen_at` writes do not count as activity. This is checked when anyone loads the lobby (one UPDATE over stale `active`/`waiting` games) and when anyone loads that game. No scheduled job. A stale game may show in the lobby until the next lobby load, which then ends it.
4. Test-mode games are covered by case 2, since the admin is their only human. The dead `is_test_mode` branch in `leave.js` goes away.

### 7. The admin role (#137)

- New column `games.admin_user_id`, filled from `created_by` for existing games. `created_by` stays as the record of who created the game. The `is_game_admin` and `admin_user_id` fields that `GET /api/games` and `GET /api/games/:id` already return switch to reading the new column.
- **Make admin.** The game admin can hand the role to any other seated human, at any time, mid-hand included. Bots can't be admin.
- **Automatic handoff.** When the admin's seat gets a `stand_in` value or is removed, `admin_user_id` becomes the remaining human (no `stand_in`) with the earliest `joined_at`. If there is none, the game is ending anyway. If a replaced admin takes their seat back, the role does not return to them; the new admin can hand it back.

### 7a. Removing a bot after this hand

- On a bot's seat, the game admin can turn "leave after this hand" on and off, the same toggle a human has for themselves. Play History shows "{bot name} will leave the game after this hand." and "{bot name} will stay in the game."
- At hand end the bot is removed like any leaver, and the game pauses on the waiting screen so a human can join.

### 8. Game Over popup

- Shown to humans still at the table when the game becomes `complete` (the existing Game Over screen).
- Lists **everyone who played in this game**: every user in this game's `hand_players`, with their game score (sum of this game's `score_events`). Includes people who left and bots. Today's list, built from current `game_players`, is wrong for this.
- People who already left, and everyone in the auto-end case, don't see it. The scores are already saved either way.

## Success criteria

1. Five humans playing; one turns on Leave after this hand, then off. The Play History shows both lines and nothing else changes at the hand's end.
2. One of five humans turns it on and leaves it on. When the hand ends, the game goes to the waiting screen with 4 players. The admin fills the seat with a bot and play resumes at hand N + 1, dealer one seat on, game scores unchanged.
3. A human confirms Leave now mid-hand. A bot finishes their hand, the hand's score goes to the leaver, and the game then pauses as in 2. The leaver can join another game right away, or rejoin this one from the waiting screen.
4. A human closes their tab. Within about 2.5 minutes, the others see "Replace {name} with bot". Pressing it works like Leave now. A player whose tab is open never gets that button shown for them.
5. The game admin leaves. The longest-seated remaining human becomes admin and can fill seats and end the game. The admin can also press Make admin on another human, who then has the admin controls.
5a. A human doesn't act on their turn for 60 seconds. The others see "Replace {name} with bot". After it is pressed, the replaced player can press Take my seat back before the hand ends and finish the hand themselves, and the game does not pause.
5b. Four humans and a bot are playing. The admin turns on leave after this hand for the bot. At hand end the game pauses, a fifth human joins, and play continues.
6. The game admin presses End game mid-hand. Every human at the table sees Game Over listing all players who played this game, including any who left earlier. The unfinished hand writes no scores.
7. The last human leaves a game with bots. The game is `complete` and gone from the lobby.
8. A game with no actions for 2 hours disappears from the lobby the next time anyone loads it.
9. No path deals a hand while any seat is empty, and no path seats a human mid-hand.
10. `npm test` passes, with tests for each rule above. `docs/RULES.md` is not changed (these are app rules, not card-game rules) unless the builder finds a game-rule effect.

## Left to the builder

- Endpoint names and request formats, and whether toggles share one endpoint.
- How Play History lines are added (`state.log` is per-hand engine state).
- How the bot strategy is called for a stand-in seat (extend `processBotTurns` and the `bot_play` check to stand-in seats; the browser trigger in `GamePage.jsx` must treat a stand-in seat like a play bot).
- The migration for the three new columns.
- The exact wording of the confirmation dialogs, and where the buttons go (the GUI redesign will move them).
