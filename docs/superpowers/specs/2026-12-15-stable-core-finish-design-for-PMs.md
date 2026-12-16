# Finishing Stable Core: Design for PMs

Two house rules and two bug fixes in one release. They complete the "2. Stable Core" milestone, which must be done before the UI redesign starts.

Issues: [#35](https://github.com/andynumber2/sheepshead/issues/35), [#230](https://github.com/andynumber2/sheepshead/issues/230), [#232](https://github.com/andynumber2/sheepshead/issues/232), [#242](https://github.com/andynumber2/sheepshead/issues/242)

## 1. Misdeal: no face, no ace, no trump

**What:** if a player is dealt only 7s, 8s, and 9s outside of Diamonds, the hand is thrown out and dealt again.

**Why:** that player has nothing to play with. Many tables call it a misdeal.

**How it works:**
1. The game stops before anyone picks. Every player's cards and the blind turn face up, and the bad hand is highlighted.
2. A 10-second countdown gives everyone time to look.
3. A "Deal again" button then appears, and any player at the table can press it.
4. The same dealer deals again. Nobody's score changes, and raised stakes carry over.

The thrown-out hand stays in the game's history. This is rare: about 1 in 2,150 hands.

## 2. The Brent rule

**What:** when the picker and partner take no tricks at all, the picker pays the whole loss and the partner pays nothing. The game already works this way. Now a table can turn it off, and then the partner pays a share.

**Why:** tables disagree on this rule.

| Example | Picker | Partner | Each opponent |
|---|---|---|---|
| Brent rule on | -9 | 0 | +3 |
| Brent rule off | -6 | -3 | +3 |

## 3. Games that fill up but never start

**What:** if something fails at the moment the last seat is filled, the game can get stuck: full, but not started. After this fix, the seat stays open and the player can try again.

**Why:** today someone has to end the game, or it sits there for two hours.

## 4. Hidden cards in a leaster

**What:** in a leaster, the two blind cards are sent to every player's browser before they should be known. They are not shown on screen, but a technical player could find them. After this fix, they are not sent.

**Why:** it makes cheating possible.

## Defaults

Both house rules are on by default, for new games and for games already running. Changing either one takes effect on the next deal.

## Success criteria

- A bad hand is caught every time, shown to everyone, and dealt again with no score change.
- Nobody can redeal before the 10 seconds are up.
- The Brent rule scores as shown above, on or off.
- A failed start never leaves a game stuck.
- No player can find the leaster blind early.

## Not included

- Grouping the growing list of game options, and a glossary that explains house rules. Both are planned for the [UI redesign](https://github.com/andynumber2/sheepshead/issues/220).
- The misleading message when the last human leaves a game: [#241](https://github.com/andynumber2/sheepshead/issues/241).
