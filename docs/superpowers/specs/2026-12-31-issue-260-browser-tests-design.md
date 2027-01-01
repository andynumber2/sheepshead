# Browser tests that fail only when the app is wrong: Design

- **Issue:** https://github.com/andynumber2/sheepshead/issues/260
- **First pull request (merged):** https://github.com/andynumber2/sheepshead/pull/277
- **Date:** 2026-12-31
- **Status:** Approved

## Why

The `browser` check can fail when the app is fine. In one run, Wrangler, which serves the app to the tests, quit with an empty error message. 48 tests then failed. Only one of them, a full game, needed the real server: https://github.com/andynumber2/sheepshead/actions/runs/52902844264/attempts/1

The check is also the slowest part of a pull request. In the latest run on `main` it took 5 min 5 s: https://github.com/andynumber2/sheepshead/actions/runs/53057832021

The first pull request updated Wrangler and keeps its log. It is not proven that the update fixes the crash. This pull request limits the damage if it happens again.

## Goals

- A Wrangler crash can fail only the full-game test.
- The wait for the browser tests is clearly shorter.
- A slow reply cannot make a test miss a timer.
- No test is lost.

## Not goals

- Changing the app. Only tests, their setup, and the GitHub workflow change.
- Explaining the old crash. Its log was not kept.

## What was checked for this design

Checked in the code on `main` at 2cfe04a, and in the two runs linked above:

- There are 162 test runs: 109 in Chromium and 50 in WebKit that answer every `/api/` call inside the browser, and 3 full games in `e2e/flow.spec.js` that use the real server.
- In the latest run, the tests ran 3 at a time. Added together they took:

| Group | Runs | Total | Longest single test |
|---|---|---|---|
| Chromium | 109 | 304 s | 5 s |
| WebKit | 50 | 263 s | 14 s |
| Full game | 3 | 122 s | 47 s |

- Setup before the tests took 51 s. 34 s of that was the browser install, which also installs 187 Ubuntu packages.
- Playwright starts every server listed in a config, whichever tests are chosen. It also deletes the output folder of the projects it is about to run.
- `vite preview` uses the dev server's proxy unless it is given its own.
- Only the `test` check is required to merge.

Not checked yet:

- How long the ready-made Playwright image takes to download on GitHub. It is about 1 GB compressed.
- Whether `git rev-parse` in `frontend/vite.config.js` works inside that image.
- Which of the 8 clock places below can really fail today.

## Part 1: two groups of tests

| | Screen tests | Full-game test |
|---|---|---|
| Files | `table`, `screens` and `play` | `flow` |
| Runs | 159 | 3 |
| Server | `vite preview`, which only serves the built files | Wrangler with a new, empty database |

- **Separate configs.** With one config, a Wrangler that fails to start would still stop every test.
- **Separate result folders**, so the second group does not delete the first one's results.
- **The preview refuses every API call** with a 404. Otherwise a call that a test forgot to answer would reach a dev server running on the same computer. Turning off the proxy alone is not enough: the preview then answers with the home page and "200 OK", which the app reads as success. A new test covers this.
- **`npm run test:e2e` still runs everything.** It builds the app once, runs the screen tests, then the full-game test. The second group runs even if the first fails, and the command fails if either does.

**Cost:** the full-game test no longer overlaps with the others on a developer's computer, so a full local run takes a little longer: 61 s against 56 s, measured once each. Each group also gets its own command, so one can be run alone.

## Part 2: three checks on GitHub

The `browser` check becomes three that run side by side: Chromium screen tests, WebKit screen tests, and the full game.

- The Chromium and WebKit checks install only their own browser. The full-game check needs both.
- Each check uploads its screenshots, results, and logs under its own name, because two uploads in one run cannot share a name. This also stops WebKit's table screenshots from overwriting Chromium's on GitHub.

**Expected wait (estimate):** about 2 min 50 s, against 5 min 5 s in the latest run. That is the Chromium check: 51 s of setup, 9 s to build and start, 304 s of tests shared by 3 workers, and about 10 s to upload and finish. The plan on the issue said 2:15 against 4:15, based on a faster run. The saving is similar: about 2 minutes.

**Measured in the first run:** the slowest browser check took 2 min 23 s: https://github.com/andynumber2/sheepshead/actions/runs/53065678517

## Part 3: wait for replies before moving the clock

These tests freeze the page's clock and move it by hand. If a reply arrives after the clock has moved, the timer it starts never runs, and the test waits for something that cannot happen.

The whole-hand tests in `e2e/play.spec.js` already wait for every reply before and after moving the clock. Eight other places do not:

- `e2e/support/states.js`: lines 39, 42, 88, 96, 101, 103 and 131
- `e2e/screens.spec.js`: line 145

All of them will use one shared helper that waits, moves the clock, and waits again. It replaces `pass` in `e2e/support/mockApi.js`, which nothing uses, and the private copy in `e2e/play.spec.js`.

### What the tests showed

- **None of the 8 places failed** with every reply delayed by 300 ms, or by 2.5 s in Chromium. The problem was the opposite: with slow replies, `trick-held` and `connection-lost` passed without reaching the moment they are named for.
- **The existing helper did not wait reliably**, including in `e2e/play.spec.js`. It counted requests from outside the page, and the news of a request could arrive after the helper had finished. It now counts inside the page.
- Two new tests, each in both browsers, check that those two states are reached when replies are slow.

Line 131 goes offline on purpose. The helper counts a failed request as finished, so it should need no special handling. The test will confirm that.

## Part 4: try Playwright's ready-made image

The image already has the browsers and the Ubuntu packages, so a run would not depend on Ubuntu's servers. The issue records one run where that download was still going after 12 minutes.

- **Keep it** if setup, from the start of the check to the start of the tests, stays under one minute in 3 runs out of 3.
- **Otherwise** keep today's install step, and report the times on the issue.
- The image version must match the installed Playwright version. If the image is kept, a unit test will fail when the two differ.

This part can only be measured on GitHub, so it comes last and needs pushes.

### Result: not used

- **Setup was fast enough in the one run measured:** 37 to 43 s: https://github.com/andynumber2/sheepshead/actions/runs/53066043342
- **The tests failed in it.** At 360x600, "Called: A♣︎ Under" was 3 px too wide in both browsers, in the same three states. The likely cause is different fonts in the image. That was not confirmed.
- Using the image would need a change to the app, or fonts installed on every run. Runs 2 and 3 were skipped, because more timings would not change that.
- **Still open:** a slow download from Ubuntu's servers can still hold up a run.

## Approaches not taken

- **Automatic retries.** They would hide timing bugs, and they do not restart a crashed Wrangler.
- **Fewer full games.** They run side by side, so dropping one barely shortens the wait.
- **Fewer sizes in WebKit.** Its check is already expected to finish before Chromium's.
- **Removing `networkidle`.** Its cost has not been measured. Look at it only if the checks are still too slow.

## Mobile app

No effect. Nothing in the app or its API changes.

## Success criteria

- [ ] With everything run locally and Wrangler killed partway, only full-game tests fail.
- [ ] With Wrangler unable to start, all 159 screen tests still run and pass.
- [ ] The list of tests before and after is the same: 162 runs, none missing.
- [ ] With every reply delayed, it is recorded which of the 8 places fail before the fix. All 8 pass after it. Any that never failed are reported.
- [ ] An API call that no test answers fails, even while a dev server is running.
- [ ] A failure in the first group does not stop the second, and the command still reports failure.
- [ ] The three checks pass on GitHub, each with its own upload, and the new wait is reported next to the old one.
- [ ] The image is kept or dropped by the rule in part 4, with the three times reported.

## Also in this pull request

- Update the description of `npm run test:e2e` in `CLAUDE.md`, and add the two new commands.
