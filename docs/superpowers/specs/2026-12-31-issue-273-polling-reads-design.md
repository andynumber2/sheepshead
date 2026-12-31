# Fewer database reads per poll: Design

- **Issue:** https://github.com/andynumber2/sheepshead/issues/273
- **Long-term replacement for polling:** https://github.com/andynumber2/sheepshead/issues/149
- **Date:** 2026-12-31
- **Status:** Approved

## Why

The free D1 plan allows 5M rows read per day. On 2026-12-29 one evening of play read 4.76M, or 95% of it. An open game page asks the server for the game every 2 seconds. Each time, the server adds up the full score history of every player in the game, only to show this game's score and today's score. The cost per poll therefore grows with every hand ever played.

The app should stay on the free plan without anyone having to think about the limit.

## Goals

- Rows read per poll no longer depend on how many hands the players have played on earlier days, except hands of the game on screen.
- A normal evening's game averages 150 rows per poll or less.
- A page that is open while nobody plays costs much less.
- Every score on screen is the same as before.

## Not goals

- Replacing polling. That is #149.
- A flat cost. Rows per poll still grow by about 5 for each hand played today, and that part starts over each day.
- The lobby's own polling, and the admin and account pages.
- A "nothing changed" reply from the server. #149 removes the need for it.

## What would make this a failure

- Any game, day, or lifetime score changes, including in test games.
- Someone who is playing notices the table updating more slowly.
- Someone loses the chance to crack because their page had slowed down.
- A player is marked absent, or a bot stops playing, because polling slowed down.

## What was measured

Rows read per poll, on a local D1 database with five players and one game of 16 hands played today:

| Older hands per player | Now | New query |
|---|---|---|
| 70 | 570 | 131 |
| 570 | 3,070 | 131 |

Both columns are the whole request. Ten hands of another game on the same day add 53 rows.

Two things made simpler versions of the query cost more than expected, and the design avoids both:

- **Sorting counts as reading.** Grouping rows that do not arrive in order reads each of them a second time.
- **The test game check reads one more row** for every score row it is applied to.

With both problems left in, the same poll would have cost about 380 rows.

## Approaches

1. **Read only today's rows and this game's rows (chosen).** One small migration. The data model does not change. The cost grows a little during a day and then starts over.
2. **Store running totals per game and per day.** The cost stays flat. It adds a second copy of the scores that has to stay correct through every way a hand can end, and "today" depends on a time zone setting. It also goes against the rule in `CLAUDE.md` that no data is kept aggregated at the game level.
3. **Go straight to #149 (WebSockets).** This removes polling, and is the right long-term answer. It is a much larger project, and the limit is a problem now.

Approach 1 was picked. The idle slowdown below is a stopgap that #149 will remove. The query fix is permanent, because a page still loads scores this way when it opens.

## Part 1: the score query

In `functions/api/games/[id]/index.js`, the one query over all history becomes two:

1. **Rows since the start of today for the players in the game**, in any game. This gives the day score, and the part of the game score that was earned today. Only the day score stops at the end of the day. The game score must not, because the day can end while a request runs, and its computed end is an hour early on the evening before the clocks go forward.
2. **This game's rows from before today.** Usually there are none. It matters when a game runs past midnight in the score time zone (US Central by default), which is 10 PM Pacific.

A player's game score is the sum of the two parts. The rows are added up in code, not grouped in SQL, so that they are not read twice.

**Test games:** they still count toward the game score and not toward the day score. The server has already loaded this game's settings, so it uses them for this game's rows. Other games played today are checked with one extra query, once per game and not once per row. That query runs only when there are such games.

**Lifetime score:** it still comes from `user_scores`. It moves into the query that loads the player list, so a normal request stays within its tested limit of 7 statements. The extra test game query above can add one more on a day with several games.

**Players shown:** unchanged. A finished game still lists everyone who played it, including people who left.

### Migration

A new migration replaces two indexes on `score_events`:

| Now | New |
|---|---|
| player | player, then date |
| game | game, then date |

Other queries that look up by player or by game alone can use the new indexes. The number of indexes stays the same, so saving a score costs no more than it does now. No score data changes.

The old and new code both give correct scores with either set of indexes, so the order of migration and deploy cannot break anything. The saving needs both: the old query still reads the full history with the new indexes, and the new query needs them to find today's rows. Run the migration first, then deploy. Running it on production needs its own go-ahead.

## Part 2: slower polling when nobody is playing

In `frontend/src/hooks/useGameState.js`:

- **When it slows down:** after 3 minutes in which the server's answer has not changed and the person has not touched the page.
- **Slow rate:** one poll every 10 seconds for an active game (normally 2 seconds). A waiting game stays at 5 seconds, because starting it can deal, pick and call in one step, and a slow page could miss the chance to crack.
- **What counts as touching the page:** a tap, a click, or a key press. Moving the mouse does not count.
- **Back to normal:** as soon as an answer differs from the one before it, or the person touches the page. A touch also asks the server at once, so the table is up to date without waiting. Coming back to a hidden tab does the same.
- **Exception, to protect cracking:** the page does not slow down while the game waits for another person (not a bot or a stand-in), no card of the hand has been played, and this person has neither picked nor passed. The same goes for a misdeal, while another person could deal again. The exception ends after 10 minutes without a change or a touch, so a page left open in an abandoned game does slow down. See below.
- **Unchanged:** a hidden tab and a finished game still do not poll. The values the hook returns stay the same, because #149 will replace what is inside it.

### Effects on other features

- **Cracking:** a bot leads the first card 5 seconds after another person's page sees the call, and that ends the chance to crack. A page that asks every 10 seconds could miss it. Someone who passed cannot crack, and neither can the picker, so the exception covers everyone who still could crack. It does not cover a recrack: a partner who passed, and has not touched the page for 3 minutes, could see a crack too late to answer it. Who has picked or passed is public, so it gives nothing away. Waiting for a bot does not count: any change a bot makes brings the page back to normal by itself. So the exception never applies when playing alone with bots, even with the summary left open. It can be removed when https://github.com/andynumber2/sheepshead/issues/257 makes the server hold the first card.
- **Retries:** the hook must still hand over every answer, even one that did not change. `useGameControl.js` relies on that to ask again for a bot card that failed to send.
- **Presence:** the server records that a player is there at most every 30 seconds, and calls them absent after 2 minutes. Polling every 10 seconds stays well inside both.
- **Bots:** a browser asks for each bot card, then refreshes. Every card is a change, so polling stays at the normal rate while bots play.
- **Open summary screen:** bots wait while it is open, so the page can go idle. Tapping "Next hand" is a touch, so it goes straight back to normal.
- **The cost to players:** someone who has not touched the page for 3 minutes, in a game where nothing happened either, can see the next move up to 10 seconds late. After that the page is back to normal.

## Mobile app

Part 1 is on the server, so a mobile app gets it without extra work. Part 2 is in the web page, so a mobile app that polls would need its own version. #149 would serve both.

## Expected result

For an evening like 2026-12-29, about 10,700 polls. These are estimates:

| | Rows read | Share of the daily limit |
|---|---|---|
| Now | 4.76M | 95% |
| Part 1 | about 1.0M | about 20% |
| Parts 1 and 2 | about 0.6M to 0.7M | about 13% |

This assumes about 90 rows per poll on average over a 16-hand game, and that 40 to 50% of that evening's polls came from games with almost no play, as estimated in the issue. A page left open in an abandoned game costs about 125,000 rows (2.5% of the daily limit) before the game is closed after 2 hours, even when the exception for cracking applies. Without the 10-minute end to that exception it would be about 470,000 rows (9%).

## Success criteria

- [ ] An automated test measures rows read for one poll, and shows the same number after hundreds of older hands are added.
- [ ] In that test, a poll 16 hands into a game reads 150 rows or less.
- [ ] Tests cover game, day, and lifetime scores for: a normal game, a test game, a second game on the same day, a game that runs past midnight, and a finished game that someone left.
- [ ] The existing score tests and the limit of 7 statements pass without being loosened.
- [ ] Hands from another game played today add about 5 rows each, not 10.
- [ ] Tests cover slowing down after 3 minutes, going back to normal after a change, a touch, and a return to the tab, and not slowing down while the person could still get to crack.
- [ ] After release, `wrangler d1 insights` shows an average of 150 rows per poll or less for a normal evening's game.

## Left to the builder

- How the hook compares one answer with the next.
- The names of the indexes and the migration file. The next number is 0006.

## Also in this pull request

Two lines in `CLAUDE.md`: check the "Up next" milestone when asked what to work on next, and log research findings on the issue they are about.
