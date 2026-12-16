# Johnny Blitzing: Design

Issue: https://github.com/andynumber2/sheepshead/issues/115

## Intent

Add an optional house rule: a player holding any 3 Jacks may blitz. It works like the existing queen blitz and pays the same x2. When a player qualifies for both, they choose which to declare. That choice is the fun of the rule: a Johnny Blitz can hide a pair of Queens.

## Rules

- **Eligibility:** the dealt 6-card hand contains 3 or 4 Jacks, and the option is on. The blind does not count.
- **When:** only on the player's turn to pick, as with the queen blitz.
- **Effect:** the player becomes picker, takes the blind, and moves to burying. The hand pays x2, stacking with other multipliers as the queen blitz does.
- **One blitz per hand:** declaring ends the picking phase, so a player who qualifies for two blitzes declares one and gets a single x2.
- **Both available:** the player sees both buttons. Declaring one does not tell the table that the other was available.

## Game option

- Setting key: `johnny_blitz`, boolean, default `false`. Label: "Johnny Blitzing".
- Stored in `games.settings_json`, so no migration is needed. A game without the key is treated as off.
- Appears wherever `double_on_bump` does: create game, change options, read-only options view, lobby summary, and settings summary text.
- A change applies from the next deal. The hand in progress is unaffected.

## Engine

- `dealHand` receives the option and evaluates eligibility with the existing queen check. A qualifying player gets an additional `potentialBlitzes` entry with type `johnny`. A player can therefore have two entries: one queen entry and one `johnny` entry.
- The existing queen rule is unchanged, including one queen entry per player.
- `blitz` accepts the declared type and requires a matching entry for that player.
- If no type is given, the player's first entry is used. Queen entries come first. This keeps replays of already recorded hands and older clients working.
- An unrecognized type, or one the player does not hold, is rejected.
- The log reads "Johnny Blitzed!".
- Scoring is unchanged.

## Server and replay

- The `blitz` action accepts a `type` in its payload. The server validates it through the engine.
- The type that was declared is recorded with the action, for humans and bots. Without it, replaying a hand with two available blitzes could show the wrong one.
- Action replay passes the recorded type to the engine.
- The detailed replay screen names the declared blitz, for example "sam Johnny Blitzed". Blitzes recorded before this change have no type and read "sam blitzed".

## Frontend

- One button per available blitz: "Black Blitz?", "Red Blitz?", "Johnny Blitz?". Each sends its own type.
- A "Johnny Blitz" badge on the picker's seat, styled alongside the existing blitz badges.
- The bot suggestion highlights only the blitz the bot would declare, not every blitz button.

## Bots

- **Decision:** unchanged. A bot that is able to blitz does so with 7 or more schwanzer points. Three Jacks are worth 6, so at least one more trump is needed. Revisit if play shows it is wrong.
- **Both available:** the bot declares the queen blitz, because that tells its partner exactly which two trump it holds.
- **Inference:** one shared table replaces the hardcoded queen lookup. It lists what each blitz announces:

  | Blitz | The blitzer was dealt at least |
  |---|---|
  | Black | 2 of: Q♣ Q♠ |
  | Red | 2 of: Q♥ Q♦ |
  | Johnny | 3 of: J♣ J♠ J♥ J♦ |

  A bot crosses off each listed card that it can see in another player's hand (including its own) or that another player has played. If exactly the announced number remain, the blitzer was dealt all of them, and they become known cards. Otherwise the bot concludes nothing about specific cards. A card played by the blitzer is never crossed off, because the blitzer may have been dealt it.
- **Effect on queens:** none. Two of two always resolves immediately, as it does today.
- **Who uses it:** only the blitzer's partner, to judge whether a trump is a guaranteed winner. This is how queen blitzes work today. The code that tracks played cards and remaining trump does not change.
- **No hidden information:** bots never act on the fact that the picker could have declared a different blitz.

## Information security

The server used to send every player's `potentialBlitzes` to every client, which would have revealed the hidden queen pair behind a Johnny Blitz. That was fixed first, in https://github.com/andynumber2/sheepshead/pull/239. Each player now receives only their own entries, and this feature relies on that.

## Approaches considered

1. **Extend the existing blitz with a new type (chosen).** One eligibility check, one action, and one scoring rule.
2. **A separate Johnny Blitz action.** Duplicates the pick, blind, and scoring flow.
3. **Check for Jacks when the player declares.** Splits the eligibility rule across deal time and declare time.

## Mobile app

The server owns eligibility and validation. A mobile client only displays the available blitzes and sends the chosen type. No tradeoffs.

## Documentation

- `docs/RULES.md`: the Johnny Blitz rule, the option and its default, and choosing between two blitzes.
- `docs/BOTS.md`: the queen blitz preference, the shared inference table, and that only the blitzer's partner uses it.

## Success criteria

- Option off: nothing changes, and 3 Jacks cannot blitz.
- Option on: 3 or 4 Jacks can blitz, and 2 cannot.
- A player with both sees both buttons, and the log, badge, and replay all show the one declared.
- Payout is x2, never x4.
- Hands recorded before this change still replay correctly.
- Tests cover eligibility, declaring each type, rejection, scoring, replay, settings, bot choice, and bot inference.

## Out of scope

- Passing while able to blitz, beyond what is allowed today (#64).
- Tuning the 7-point bot threshold.