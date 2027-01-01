# Bots wait before the first lead: Design

- **Issue:** https://github.com/andynumber2/sheepshead/issues/257
- **Related:** https://github.com/andynumber2/sheepshead/issues/149 (Durable Objects and WebSockets)
- **Date:** 2026-12-31
- **Status:** Approved on 2026-12-31

## Why

After a hand, each person reads a summary screen until they tap "Next hand". The server has already dealt the next hand, and bots may already have picked and called. Any other person's browser can then make a bot lead the first card, which ends the chance to crack. Someone still reading the summary loses a chance they never saw.

A bot should not take that chance away. A person may: leading quickly to stop a crack is part of the game.

## Goals

- A bot does not lead the first card while a person who could still get to crack may be reading the summary, up to a limit.
- Everyone who reaches the table gets a fixed time to decide, and everyone sees how much is left.
- There is no wait when nobody can crack.
- The behavior of the table that is not a card rule is written down in one place.

## Not goals

- Slowing down a person's lead, in any situation.
- Changing who may crack or recrack, or what they are worth.
- Making bots crack.
- Waiting for people at any point after the first card.

## What would make this a failure

- A person who wants to lead quickly is held back.
- The wait, the countdown, or the messages hint at who the partner is.
- A bot never leads, and the hand is stuck.
- Hands feel slow when nobody has anything to decide.

## The rule

The wait applies only to a bot, or a stand-in bot, leading the first card of a hand.

**Who the table waits for:** every person who has not had their turn to pick or pass in this hand. The picker has had their turn. Bots, and people whose seat a bot is playing, do not count. This is public information, so it gives nothing away. The partner is waited for like anyone else, even though they cannot crack.

**How long:**

1. The wait starts when the first card becomes a bot's to lead. That is normally the moment the picker calls.
2. Each of those people gets until 10 seconds after their own screen first shows the table in this state.
3. Someone whose screen has not shown it yet gets until 30 seconds after the wait started.
4. The bot may lead once the time of every one of them has passed.

**No wait at all** in these cases. The bot leads after its usual 0.7 seconds, instead of today's 5:

- Every person has had their turn, and nobody has cracked.
- The hand is a Leaster, which has no cracking.
- Someone has recracked. Nothing more can be raised.
- Someone has cracked, and no other person is playing. Bots never recrack.

**After a crack,** when another person is playing, the bot waits at least 10 more seconds, so the picker or partner can recrack. This applies even if nobody is left who has not had a turn, for example because the person who cracked then left. It also applies whoever the picker and partner are, because acting on it would point to the partner. The person who cracked is no longer waited for. Anyone else still on the summary keeps their time from point 3, because they may be the partner.

Test games have no wait, because their admin plays the bots' cards by hand.

### Examples

| Situation | The bot leads |
|---|---|
| Two people, neither has had a turn. One is at the table at once, the other closes the summary after 12 seconds | at 22 seconds |
| The same, but the other closes the summary after 29 seconds | at 39 seconds |
| The same, but the other never closes it | at 30 seconds |
| One person is at the table, the other has already passed | at 10 seconds |
| One person, alone with bots, reads the summary for 2 minutes | 10 seconds after they close it |
| A crack at second 8 of a 10 second wait, with another person playing | at 18 seconds |
| Everyone has picked or passed | at once (0.7 seconds) |

A lead also needs somebody's browser to ask for it. While every open page is on a summary, no bot leads, even after the time has passed. This is how it works today, and it is why reading alone for 2 minutes costs nothing.

## Approaches

1. **The server keeps the clock, and each browser says when its player can see the table (chosen).** The server refuses a bot's lead until the time is up. The same rule holds for every client.
2. **A fixed 30 second wait on the server, with no message.** Simpler, but every such hand waits the full 30 seconds, including when playing alone with bots.
3. **Keep the wait in the browser, and make it longer.** A browser cannot know whether another person is still reading, so this cannot solve the problem.

## How it works

### Server

- **When the wait starts** is stored in the game state, where the bots already stop before the first lead (`processBotTurns`). Every way of reaching that point goes through there: the first hand of a game, a resumed game, the next hand, and a person leaving while it was their lead.
- **A new message, "at the table",** records when a person's screen first showed the table in this hand. It names the hand, so a late message about an old hand does nothing. Only the first one per person per hand counts, so nobody can stretch the wait by repeating it. It is not a move: it does not go into the hand's history, and replays ignore it.
- **The time of a crack** is stored as well.
- **One function decides** how long the bot still has to wait, from the state, the seats, and the current time. It reads the seats at that moment, so someone who leaves or is replaced is no longer waited for. Both the refusal and the countdown use it. Like the misdeal wait, the time comes from the server; the game engine does not read the clock.
- **An early request for a bot's lead is refused with an error,** not answered with success. An open page from before the release would take success to mean that the card was played, and never ask again.
- **The game response** gives the seconds left, and tells the caller whether the table is waiting to hear from them. It does not send stored times, or say who has or has not reported.

There is no database migration. A hand in progress during the release has no stored start, and then there is no wait for that one hand.

### Browser

- It sends "at the table" when the server waits for this player, this hand is the one drawn on the table, and nothing covers it: no summary, no notice, no finished trick. The result of every earlier hand must have been dealt with first. Checking only that nothing covers the table is not enough: for a moment after a hand ends, and while its summary fails to load, the table is uncovered and the summary still follows. A message sent then would start the 10 seconds while the person reads. So it is sent after "Next hand" is tapped, and also after a page reload and on the first hand of a game, where there is no summary.
- It asks for the bot's lead when the time is up, instead of after its own 5 seconds. Whenever the server's time changes, up or down, it waits for the new time. Today's timer is set once per card and would keep the old time. If it is refused, it tries again.
- It counts down locally from the seconds the server sends, as the misdeal screen does. The number can jump. It drops when the last person arrives early (say from 25 to 10), and rises when someone arrives late (say from 1 to 10) or cracks.

### Simplification that comes with it

Since 10 seconds start only when a person's own screen shows the call, a page that polls slowly no longer misses the chance: it learns of the call within 10 seconds, well inside the 30. So these parts of #273 can go:

- `awaitsCrackChance` in `frontend/src/game/decisions.js`, and the third argument of `useGameState`
- the rule that a waiting game does not slow down

A partner who has passed is also covered now. Seeing the call brings a slow page back to normal speed for 3 minutes, so it sees a crack in time to recrack.

## What players see (approved wording)

| Where | Who | Text |
|---|---|---|
| Status line | everyone who is not being asked to crack | `Kim leads in 8 seconds` (`1 second`) |
| Under the Crack or Recrack button | the person who has that button | `8 seconds left` |

After a crack the line starts with the news, and leaves out the stakes, which the top corner shows: `Emma cracked. Kim leads in 8 seconds`. The same goes for a recrack, and for the line without a countdown: `Emma cracked. Your lead`.

Today the status line says `Kim's turn` at that moment. The question `Emma picked and called A♣. Crack?` stays as it is. Each person sees only their own button, as they do today.

A screen reader must not read out every second.

## Documentation

**A new page, `docs/TABLE.md`:** how the app runs a table, apart from the card rules (`docs/RULES.md`) and the bots' strategy (`docs/BOTS.md`). It is in plain English, with the file where each thing is decided. A search of the code found these behaviors. Only the misdeal wait is in those two documents today:

| Behavior | Now |
|---|---|
| Wait before a bot leads the first card | this design |
| Who moves the bots: any player's open page asks for each card, so the fastest page sets the pace | 0.7 seconds per card |
| Bots pick, bury, and call at once | no delay |
| A finished trick stays on the table, and that page asks for no bot card meanwhile | 1.7 seconds |
| A page with a summary or notice open asks for no bot card | until it is closed |
| The last card of a hand plays itself | after 0.5 seconds |
| Wait before a misdeal can be dealt again | 10 seconds |
| A player can be replaced with a bot | gone for 2 minutes, or 60 seconds without acting on their turn |
| Leaving after the hand, leaving now, and taking a seat back | described in the game endings design |
| An open page checks for changes | every 2 seconds, or 10 when idle for 3 minutes |
| A game with no moves ends | after 2 hours |

**`CLAUDE.md`** gets a short rule like the ones for RULES and BOTS: when this behavior changes, update `docs/TABLE.md`.

**`docs/RULES.md` and the app's rules page do not change.** Who may crack, and when, stays the same. Nothing on either page becomes wrong.

## Mobile app

The rule and the clock are on the server, so a mobile app gets the same wait. It has to send "at the table" and show the seconds left. If it does not send it, the table waits the full 30 seconds. With #149 the server could lead by itself when the time is up; the rule stays the same.

## Success criteria

- [ ] Server tests cover every row of the examples table.
- [ ] Server tests cover: no wait for a Leaster, after a recrack, after a crack with no other person playing, and in a test game.
- [ ] A server test covers the 10 seconds after a crack when nobody is left who has not had a turn.
- [ ] A person can always lead the first card at once, also while others are on the summary and right after a crack.
- [ ] A repeated "at the table", or one for an old hand, changes nothing.
- [ ] Someone who leaves or is replaced during the wait is no longer waited for.
- [ ] The wait also works on the first hand of a game and after a game resumes.
- [ ] The response never says who has reported, and looks the same to everyone except for whether the table waits for the caller.
- [ ] Browser tests cover: no message while the summary is open, before it opens, or while it fails to load; one after it closes; the countdown going up and down; and asking again after a refusal.
- [ ] The countdown fits on all eight screen sizes, including with the longest names.
- [ ] `docs/TABLE.md` covers every behavior in the table under Documentation.
- [ ] After release, live play shows whether 10 and 30 seconds feel right.

## Left to the builder

- Names of the message, the state fields, and the functions.
- Where the seconds sit under the button.
- The order of the work.
