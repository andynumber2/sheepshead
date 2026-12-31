# Finishing Stable Core: Design

Four changes, shipped in one pull request. Together they close the "2. Stable Core" milestone.

| Part | Issue |
|---|---|
| A. Misdeal: no face, no ace, no trump | https://github.com/andynumber2/sheepshead/issues/35 |
| B. Brent rule as a game option | https://github.com/andynumber2/sheepshead/issues/230 |
| C. A full game can get stuck without starting | https://github.com/andynumber2/sheepshead/issues/232 |
| D. Leaster blind is sent to every player | https://github.com/andynumber2/sheepshead/issues/242 |

Items marked **(call)** were decided while writing this, not by the product owner.

## Intent

- **A:** a hand of only 7s, 8s, and 9s of fail suits is unplayable. The table should see that it happened, then get a fresh deal.
- **B:** who pays when the picker team takes no tricks varies by table, so tables should be able to choose.
- **C and D:** bugs to fix before work moves on to the UI redesign.

## A. Misdeal

### Rule

- A hand is a misdeal when any player's six dealt cards are all 7s, 8s, or 9s of Clubs, Spades, or Hearts. The blind does not count.
- At most one player can have such a hand, because only nine of these cards exist.
- It happens in about 1 in 2,150 deals.
- The check runs on every deal when the option is on: the first hand, each later hand, a redeal after a doubler, a resumed game, and the redeal after a misdeal.

### What players see

1. Picking does not start. Every hand and the blind are face up for everyone, with the misdealt hand highlighted.
2. A heading names the player: "Misdeal: Sam has no face, no ace, no trump."
3. A countdown runs for 10 seconds. No button is shown while it runs.
4. After 10 seconds, a "Deal again" button appears for every seated human. The first press deals the next hand for the whole table. Nothing is dealt until someone presses it.

```
 MISDEAL: Sam has no face, no ace, no trump
 Sam    7C 8C 9S 7H 8H 9H   <- highlighted
 Bot 1  QC JD AS ...
 Blind  10D KC
        You can deal again in 7 seconds
```

After the countdown, the last line is replaced by the button.

### Redeal

- The same player deals again.
- Nobody scores, and no score rows are written.
- The doubler multiplier carries over unchanged.
- The redeal has a new hand number, as a doubler redeal does. The database allows only one deal per hand number.
- Option changes made during the misdeal apply to the redeal, as they do for any next deal.

### Game state

- A misdeal is a new phase, `misdeal`, stored with the misdealt player's id and the time when a redeal is allowed. The engine detects the misdeal. The server sets the time, because the engine does not read the clock.
- No one is on turn during this phase, so bots do not act.
- Every player's view shows all hands and the blind in this phase only. Other phases hide exactly what they hide today, apart from part D.

### Redeal action

- A new action, `redeal`, is accepted from any seated human whose seat is not being played by a bot.
- Before the 10 seconds are up, the server rejects it. The wait is enforced by the server, not only by the screen.
- If the game has already moved past that misdeal, the request succeeds and does nothing. Two people pressing at once must produce one redeal and no error message. This includes the case where the first press paused or ended the game, so it must be decided before the existing "Game is not active" and "hand number changed on retry" checks.
- The request names the hand number it is for, so a late press can never redeal a later hand.
- Client clocks can be wrong, so the server sends the seconds remaining, and the client counts down from that. The client does not compare its own clock to a server time.

### Leaving during a misdeal

- "Leave now", "Leave after this hand", and replacing an absent player all work during a misdeal.
- If a seat is leaving, pressing "Deal again" closes the misdealt hand, removes that seat, and pauses the game, as happens after any hand. When the seat is filled, the same seat deals again and the multiplier is kept. A game that paused after a normal hand still moves to the next dealer.

### History

- The misdealt hand is stored with variant `misdeal` and marked complete when the redeal happens. Like any hand, its recap is not available before then.
- The game log names the misdeal and links to that hand's recap. The log only links lines written as `--- Hand N complete ---` today, so either the misdeal writes that line too, or the log learns a new one.
- The recap shows the variant as "Misdeal", names the player, and shows every dealt hand and the blind. It shows no trick table and no scores.
- The recap digest includes the blind only for normal hands today, so it needs a change. Replay rejects action types it does not know, so a `redeal` recorded as a hand action must be added there.
- The detailed replay page must open a misdealt hand without an error.
- The test-mode rewind actions are rejected during a misdeal, because there is nothing to rewind. **(call)**

### Option

- Setting key: `misdeal`. Label: "Misdeal: no face, no ace, no trump". Summary text: "Misdeal: on".

## B. Brent rule

### Rule

The Brent rule applies when the picker has a partner and the picker team takes no tricks.

| | Picker | Partner | Each opponent |
|---|---|---|---|
| On (today's behavior) | -9 | 0 | +3 |
| Off | -6 | -3 | +3 |

These are the scores at x3 for Schwarz with no other multiplier. Other multipliers apply as they do today. Going alone scores the same either way, and so does a hand where the picker team took a trick.

### Behavior

- Setting key: `brent_rule`. Label: "Brent rule". Summary text: "Brent rule: on".
- The setting is copied into the hand when it is dealt, so a change applies from the next deal. A hand already in progress when this ships has no value stored and scores with the rule on.
- When the rule changes a score, the game log says so: "Brent rule: only the picker pays." The line uses the same condition as the scoring, so it never appears in a leaster or when the picker goes alone.
- Bots do not use this rule in any decision, so bot strategy and `docs/BOTS.md` do not change.

## Both options

- Both are on by default. A game with no stored value, including one already running, is treated as on.
- This differs from the existing options, where a missing value means off. One shared function must decide how stored settings are read, and the server, the engine setup, and the summary text must all use it, so a missing value cannot mean different things in different places. Existing options keep their current meaning. Stored values can be `1` or `0` as well as `true` or `false`, so `0` means off, not missing. The frontend has its own fallback values, and those must also be on for these two options.
- Both appear wherever `johnny_blitz` does in create game, change options, the read-only options view, and the settings summary. They do not appear in the one-line game description in the lobby list, which is already crowded. **(call)**
- Neither has a tooltip.
- No database migration is needed. Options are stored as JSON, and the hand variant column is free text.

## C. A full game can get stuck without starting

### Cause

Taking the last seat and starting the game are separate writes. If the start fails, the seat stays taken. The game is then full but still waiting, and every way to start it refuses because it is full.

### Fix

- Filling the last seat and starting the game become one all-or-nothing write. This covers joining, filling with bots, and creating a test-mode game.
- If it fails, no seat is taken, the game keeps waiting with its open seats, and the user can try again.
- The start must also fail cleanly if the seats changed after they were read, for example because someone left at the same moment. A game must never start with a player who is not seated.
- When a request loses a race with another one, the user gets a 409 with "The game changed. Please try again." This covers two people taking the same seat, two requests starting the same new game, and two requests resuming the same paused game.
- Any other failure stays a 500 and is logged.
- If starting a test-mode game fails, the bot seats are not taken. The admin is left alone in a waiting game and can leave it, which ends it. **(call)**
- Joining a seat that is not the last one behaves as it does today, except that losing a race for it is also a 409.

What the plan must account for:

- The start reads the seated players from the database, and so do the bot run and any deal that happens inside it (after a doubler or a Schwanzer). Once the last seat is part of the same write, those reads cannot see it. The new seats must be passed to every one of them.
- A new game has no version to check, and leaving a waiting game changes no version. The start needs its own check that the seats are still the ones it dealt to.

Bot user accounts created to fill seats may remain after a failed start. They return to the pool and are reused.

## D. Leaster blind

- In a leaster, the blind's two cards are hidden from every player's view until they are awarded to the winner of the last trick. The number of cards stays visible.
- Awarding the blind and scoring are unchanged.

## Approaches considered

**Misdeal**
1. **A stop in the game that the whole table sees, ended by a button after 10 seconds (chosen).** Everyone sees the same thing, and nobody can skip it early. The cost is that the table waits for someone to press the button.
2. **Redeal immediately and show the old hand in a dismissible panel.** Nobody waits, but the next hand starts behind the panel, and the requirement is to show the hands before redealing.
3. **Redeal automatically after a timer.** Nobody has to press anything, but the server has no timers, so some player's browser would have to trigger it.

**Stuck game**
1. **One all-or-nothing write (chosen).** The broken state cannot occur.
2. **Let a full waiting game be started again.** Smaller change, but the broken state still occurs and someone has to notice it.

## Mobile app

- The server owns misdeal detection, the 10-second wait, and scoring. A mobile client displays the phase and sends `redeal`.
- Tradeoff: a client that does not know the `misdeal` phase would show a table where nobody is on turn. No mobile client exists yet, so nothing breaks today.

## Documentation

`docs/RULES.md` gets the misdeal rule and its option, the Brent rule under its name with both behaviors, and a note that both are on by default.

## Success criteria

**Misdeal**
- Six 7s, 8s, and 9s of fail suits is a misdeal. A hand with one Ten, or with one Diamond, is not.
- With the option off, such a hand plays normally.
- Every player sees all hands and the blind during a misdeal, and not in any other phase.
- A redeal before 10 seconds is rejected. After 10 seconds it works for any seated human.
- The redeal keeps the dealer and the multiplier, and no scores change.
- Two presses at once produce one redeal and no error.
- A seat leaving during a misdeal pauses the game, and the same seat deals when it resumes.
- The recap and the replay open for a misdealt hand.

**Brent rule**
- On and off score as in the table, with other multipliers applied.
- A hand in progress at release, and a game with no stored value, score as they do today.

**Stuck game**
- A forced failure during start leaves the seat open and the game waiting, for join, fill with bots, and resuming a paused game. Trying again then works.
- Losing a race returns 409 and leaves no partial writes.

**Leaster blind**
- No player's view of a leaster in progress contains the blind's cards. The last trick winner still receives them.

**Overall**
- `npm test` and `npm run build` pass.
- The misdeal screen is checked in the running app with a rigged deal. The rigging is not shipped.

## Out of scope

- Grouping the game options, and a glossary of house rules. Both are noted on the UI redesign: https://github.com/andynumber2/sheepshead/issues/220.
- The misleading "Leave now" message for the last human: https://github.com/andynumber2/sheepshead/issues/241.
- A tooltip for the Brent rule.
- Changes to bot strategy.
- Repairing games already stuck. The game admin can end them, and the 2-hour sweep does it automatically.
