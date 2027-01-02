# How the App Runs a Table

This page describes what the app does around the card game: when it waits, who moves the bots, and what happens when a player leaves. It is for people who work on the app.

- The rules of the card game are in [RULES.md](RULES.md).
- How a bot chooses what to do is in [BOTS.md](BOTS.md).

Keep this page in sync with the code. Each section names the files that decide it.

A **person** here is a human player whose seat is not being played by a bot. A **stand-in** is a bot that plays the seat of a person who left or was replaced.

---

## The wait before a bot leads the first card

Files: `functions/api/_firstLead.js` (the rule), `frontend/src/game/useFirstLead.js` (the page's part)

Nobody can crack once the first card is led. Bots pick and call at once, so without a wait a bot could lead while a person is still reading the last hand's result. That person would lose a chance to crack that they never saw. So a bot, or a stand-in, waits before it leads the first card of a hand.

**A person never has to wait.** Leading fast to stop a crack is part of the game.

**Who the table waits for:** every person who has not had their turn to pick or pass in this hand. The partner is waited for too, although they cannot crack. Leaving them out would show who the partner is.

**How long:**

- Each of them gets until 10 seconds after their own screen first shows the table in this hand.
- Someone whose screen has not shown it yet gets until 30 seconds after the wait started. It starts when the first card becomes a bot's to lead, normally at the call.
- The bot may lead once everyone's time has passed.

**After a crack,** if another person is playing, the bot waits at least 10 more seconds, so that the picker or partner can recrack. This does not depend on who they are, for the same reason as above. The table no longer waits for the one who cracked.

**No wait,** so the bot leads after its usual 0.7 seconds:

- every person has picked or passed, and nobody cracked
- the hand is a Leaster
- someone recracked
- someone cracked, and no other person is playing (bots never recrack)
- the game is a test game

| Situation | The bot leads |
|---|---|
| Two people, neither has had a turn. One is at the table at once, the other closes the result after 12 seconds | at 22 seconds |
| The same, but the other closes it after 29 seconds | at 39 seconds |
| The same, but the other never closes it | at 30 seconds |
| One person is at the table, the other has already passed | at 10 seconds |
| One person, alone with bots, reads the result for 2 minutes | 10 seconds after they close it |
| A crack at second 8 of a 10-second wait, with another person playing | at 18 seconds |
| Everyone has picked or passed | at once |

**How it works:**

- The server keeps the times and refuses a bot's card that comes too early.
- A page sends `at_table` when its player can see the newest hand and has nothing left to read first. It sends nothing from a hidden tab. Only the first message of each person in a hand counts, so a reload does not restart the 10 seconds.
- Everyone sees the time left. It can go up as well as down, because someone arrives late or cracks. At zero the Crack or Recrack button goes too, although the bot's card takes a moment to arrive. The server never says who it is waiting for, except to that person.
- **Every app that connects to the server must send `at_table`.** For a player whose app does not, the table waits the full 30 seconds.

## How bots move

Files: `functions/api/_botHelpers.js` (`processBotTurns`), `frontend/src/game/useGameControl.js`

- **Picking, burying, and calling happen at once.** When a person acts, or a hand is dealt, the server lets every bot act until a person has the turn or the first card is next.
- **Cards are played one at a time, because a page asks for them.** When a bot has the turn, the page of each seated player asks for its card after 0.7 seconds. The first request plays the card, and the server ignores the others. So the fastest page sets the pace for everyone.
- **When no page asks, no bot plays.** That happens while every open page shows a result, or when no page is open.
- People who only watch never move the bots. In a test game the admin plays the bots' cards by hand.

## What a page holds back

Files: `frontend/src/game/useTableFlow.js`, `frontend/src/game/useGameControl.js`

The server moves on at once: when the last card of a hand falls, the next hand is already dealt. Each page lets its own player follow.

- **A finished trick** stays on the table for 1.7 seconds.
- **The result of a hand** stays until its player closes it. So does the notice that everyone passed.
- While any of these shows, that page asks for no bot card, and its player cannot act. Other pages are not held up.
- **The last card of a hand plays itself** after 0.5 seconds, since there is nothing left to choose.

**One player, two screens:** a player can have the game open twice, for example on a phone and a computer. Each screen then plays that last card. So every card a page sends says which card it is: the hand, how many tricks are finished, and how many cards are in the current trick. The server plays the first one and ignores a late one without an error, even if the game has paused or ended since. This also holds for a card the player taps. Every app that connects to the server should send these three numbers. Without them, a late card gets an error.

## After a misdeal

Files: `functions/api/_deal.js`, `functions/api/games/[id]/action.js` (`redeal`)

All cards are shown, and nobody may deal again for 10 seconds, so that everyone can look. After that any seated person may. The server keeps the time. The misdeal itself is a rule: see [RULES.md](RULES.md).

## When a player leaves or stops playing

Files: `functions/api/_seats.js`, `functions/api/games/[id]/action.js`, `functions/api/_botHelpers.js` (`dealNextHand`)

- **Leave after this hand:** the player finishes the hand and then gives up the seat.
- **Leave now:** a stand-in plays the rest of the hand, and its result counts for the player who left. If no person remains, the game ends and the hand does not count.
- **Replace with a bot:** any other person at the table may do this to someone whose page has not been heard from for 2 minutes, or who has the turn while nothing has happened in the hand for 60 seconds. That player may take the seat back until the hand ends, which starts a new 60 seconds. A player who left may not.
- **After the hand,** the seats of everyone who left or was replaced become free. The game then waits for new players, or ends if no person remains.

The reasons are in the [game endings design](superpowers/specs/2026-12-11-game-endings-design.md).

## How a page stays up to date, and when a game ends by itself

Files: `frontend/src/hooks/useGameState.js`, `functions/api/_seats.js` (`sweepStaleGames`)

- An open page asks the server for news every 2 seconds during a game, and every 5 seconds in a waiting room.
- After 3 minutes without a change or a touch, it asks every 10 seconds. A change or a touch brings back the normal rate.
- A hidden tab does not ask at all. Its player therefore counts as gone after 2 minutes.
- A game in which nobody does anything for 2 hours ends the next time someone opens it or the lobby. An open page alone does not keep it going.
