# Game Endings and Leaving: Summary for PMs

Covers GitHub issues #153, #76, #98, #137, and #116. The engineering version is `2026-12-11-game-endings-design.md`.

## The problem

Games never end, and one person leaving breaks the game for everyone.

- When the group is done for the night, some people click Leave, some close the tab, and some leave it open. The game stays in the lobby forever.
- When one person has to go, the other four can't keep playing. Depending on who's at the table, the game either freezes or ends for everyone, and they have to start a new game.
- The end-of-game score screen leaves out anyone who already left.

## What we're building

### Leaving

- **Leave after this hand.** A toggle. The player finishes the current hand and is removed when it ends. They can turn it off any time before then. Play History shows "Andy will leave the game after this hand." and, if they change their mind, "Andy will stay in the game."
- **Leave now.** Asks for confirmation. A bot plays the rest of the hand in the leaver's seat. **The leaver still gets that hand's score**, so leaving can't be used to dodge a losing hand. The exception: if the leaver is the last human playing, the game ends at once and the unfinished hand doesn't count. The confirmation and the Play History line say so.
- **Replace with bot.** If a player's tab has been gone for 2 minutes (closed, asleep, or offline), or it's their turn and they haven't acted for 60 seconds (Boot Idler, #116), the others see a "Replace Andy with bot" button. Anyone at the table can press it, and a bot plays the rest of the hand for them.
- **Take my seat back.** A replaced player who returns before the hand ends can press "Take my seat back" and finish the hand themselves. The game then carries on without pausing. This keeps Boot Idler fair to someone who stepped away briefly.

### After someone leaves

When the hand ends, the game pauses on the same waiting screen a new game uses, with the open seat. The game admin can fill it with a bot, or wait for a human to join. The person who left can rejoin. When the table is full again, play continues from the next hand, and each player's score for the game keeps adding up.

The game admin can hand the admin role to another human at any time (#137). If the admin leaves or is replaced, the person who's been at the table longest becomes admin.

The game admin can also mark a bot to leave after the current hand. The game then pauses with an open seat so a human can join, without ending the game.

### Ending a game

A game ends when:

1. **The game admin presses End game** (with a confirmation). Site admins can also end any game from the lobby, which fixes stuck games without opening them.
2. **The last human leaves.**
3. **Nobody has done anything for 2 hours.** This cleans out abandoned games left in the lobby.

A hand that is unfinished when the game ends doesn't count.

When a game ends, everyone still at the table sees the Game Over screen. It lists **everyone who played in that game**, including people who left earlier, with their scores for that game.

## Decisions made

- A bot finishes the hand for a leaver, and the leaver keeps that hand's score (chosen over giving the score to the bot).
- No human ever joins in the middle of a hand.
- Replace with bot is a button pressed by the people still playing, not automatic, so nobody gets kicked for stepping away briefly. A replaced player can take their seat back until the hand ends.
- The idle timer is fixed at 60 seconds and counts any decision a player owes (pick or pass, bury, call, play), not only playing a card.
- Ending stale games happens when someone loads the lobby or the game, not on a timer. No new server component.

## Out of scope / deferred

- Spectator mode, and a spectator taking an open seat (#75, milestone 3).
- Ending a game at a target score or number of hands.
- A visual indicator for "leaving after this hand" beyond the Play History line. The GUI redesign will decide that.
- A configurable idle timer.
- Taking your seat back after the hand has ended (you rejoin from the waiting screen instead), or after choosing Leave now.

## Mobile app impact

Absence detection depends on the app checking in with the server, which the web app does every 2 seconds. A future mobile app needs to do the same, or send a periodic check-in. That's small and doesn't block anything.

## Success criteria

1. Turning Leave after this hand on and then off changes nothing except two Play History lines.
2. A player who leaves after the hand is removed when it ends. The game waits with the open seat, and once the seat is filled play continues with scores intact.
3. A player who leaves now gets a bot finishing their hand and keeps that hand's score.
4. A closed tab produces a Replace button within about 2.5 minutes, and so does 60 seconds of not acting on your turn. An open tab of someone who is acting never does.
5. A replaced player can take their seat back before the hand ends, and the game doesn't pause.
6. If the admin leaves, someone else becomes admin. The admin can also hand the role over on purpose.
7. The admin can swap a bot for a human by removing the bot after a hand, without ending the game.
8. End game shows every human at the table the Game Over screen, listing everyone who played that game.
9. When the last human leaves, the game ends and disappears from the lobby.
10. Games idle for 2 hours disappear from the lobby.
11. Nobody ever joins mid-hand, and no hand is dealt with an empty seat.
12. All automated tests pass, with new tests covering each rule.
