# Fewer database reads per poll: Design for PMs

Issue: https://github.com/andynumber2/sheepshead/issues/273

## What we are building

Two changes that let the app stay on Cloudflare's free database plan:

1. **Look up only the scores we show.** The server stops rereading every player's whole score history each time it updates the table.
2. **Check less often when nobody is playing.** A game page that has been left open slows down until something happens.

## Why

The free plan allows 5 million database rows read per day. One evening of play on December 29 used 95% of that. The cost also rises with every hand anyone plays, so the same evening would cost more each month.

## How it works

**Scores.** An open game page asks the server for updates every 2 seconds. Today, each request adds up every hand each player has ever played, just to show this game's score and today's score. After the change, it reads only today's hands, plus any earlier hands of the same game.

**Idle pages.** If nothing changes in the game for 3 minutes, and the person does not tap, click, or type, the page checks every 10 seconds instead. It goes back to normal as soon as anything happens.

The waiting room does not slow down, so that nobody misses the start of a hand. There is one more exception. A page does not slow down while its player is waiting for another person (not a bot) and may still get the chance to crack. That chance lasts only about 5 seconds, so a slow page could miss it. After 10 quiet minutes the page slows down anyway, because the game has most likely been abandoned.

## What players will notice

Almost nothing. Scores are the same, and play runs at the same speed. Someone who has left a quiet game open for more than 3 minutes may see the next move up to 10 seconds late.

## Expected result

For an evening like December 29 (estimates):

| | Share of the daily limit |
|---|---|
| Now | 95% |
| With the score change | about 20% |
| With both changes | about 13% |

## Is this a permanent fix?

Partly. The score change is permanent. The idle slowdown is a stopgap: the long-term plan is for the server to send updates by itself, so pages no longer have to ask (https://github.com/andynumber2/sheepshead/issues/149). That is a much larger project, and the limit is a problem now.

## Risks

- **A wrong score.** This is the main risk. Tests will cover test games, two games on the same day, games that run past midnight, and games that someone left.
- **A small database change on the live site.** It changes how scores are looked up, not the scores themselves. It will not be run without a separate go-ahead.

## Success criteria

- The cost of an update no longer rises with the hands played on earlier days, except hands of the same game.
- A normal evening's game averages 150 rows per update or less. On December 29 it was 445.
- Every game, day, and lifetime score is the same as before.
- Idle pages slow down, and catch up as soon as play resumes.
- Nobody loses the chance to crack because their page had slowed down.

## Not included

- Having the server send updates by itself (#149).
- The lobby, admin, and account pages.
- Idle slowdown for a future mobile app. The app would get the score change without extra work, but would need its own idle rule.
