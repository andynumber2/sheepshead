# Johnny Blitzing: Design for PMs

Issue: https://github.com/andynumber2/sheepshead/issues/115

## What we are building

A new optional house rule. Today, a player dealt both black Queens or both red Queens can "blitz": they must pick, and the hand pays double. With Johnny Blitzing on, a player dealt any 3 Jacks can do the same.

## Why

It is a fun variant that also adds bluffing. A player with a pair of Queens and 3 Jacks chooses which blitz to announce. Announcing the Jacks keeps the Queens secret, for the same payout.

## How it works for players

1. The game creator turns on "Johnny Blitzing" in the game options. It is off by default.
2. A player dealt 3 or 4 Jacks sees a "Johnny Blitz?" button on their turn to pick.
3. A player who also has a Queen pair sees both blitz buttons and picks one.
4. The table sees a log message and a badge for the announced blitz only.
5. The hand pays double. It never pays double twice.

Changing the option in the middle of a game takes effect on the next deal.

## How bots behave

- Bots use the same hand-strength rule as they do for Queen blitzes today.
- A bot that qualifies for both announces the Queens, because that helps its partner more.
- Bots know that a Johnny Blitzer has 3 Jacks. They do not guess which ones, and they do not act on anything that has not been shown.
- Once the fourth Jack turns up in another player's hand or is played by another player, the other three must be the Johnny Blitzer's. Only the blitzer's partner uses this when choosing cards, the same as with Queen blitzes today.

## Dependency, already done

The server used to send every player's blitz eligibility to everyone, so a technical user could have seen through the bluff. That is fixed: https://github.com/andynumber2/sheepshead/pull/239.

## Success criteria

- With the option off, the game plays exactly as it does today.
- With the option on, 3 or 4 Jacks can blitz, and 2 cannot.
- Players who qualify for both can choose, and the table sees only their choice.
- The payout is double.
- Past hands still replay correctly.

## Not included

- Changes to how strong a hand bots need before they blitz.
- Passing while able to blitz, beyond what is allowed today (#64).