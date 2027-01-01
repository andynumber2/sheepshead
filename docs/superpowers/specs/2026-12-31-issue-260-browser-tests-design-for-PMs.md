# Browser tests that fail only when the app is wrong: Design for PMs

Issue: https://github.com/andynumber2/sheepshead/issues/260

This is the short version of the design with the same name. It is the same design, not a second one.

## What we are building

Every change to the app is tested in real browsers before it is merged. We are rearranging those tests so that they are easier to trust and faster. The app itself does not change.

## Why

- **False alarms.** In one run, the program that serves the app to the tests crashed, and 48 tests failed. Only one of them needed that program. Nothing was shown to be wrong with the app.
- **Waiting.** The browser tests took about 5 minutes in the latest run, longer than any other check.

## How it works

1. **Separate the tests that need the real server.** Only the test that plays a full game needs it. The other 159 of 162 test runs will use a much simpler one, so a crash can no longer take them down.
2. **Run three groups side by side.** One for Chrome's engine, one for Safari's engine, and one for the full game.
3. **Remove a timing weakness.** In eight places, a slow reply can make a test wait for something that will never happen. Those places will wait for the reply first.
4. **Try a ready-made test machine.** Today each run downloads 187 software packages, and a slow download has held up a run before. The ready-made version started quickly, but one label on the table came out slightly too wide there and failed its tests, so we are not using it. A slow download can still hold up a run.

## Expected result

| | Now | After (estimate) |
|---|---|---|
| Wait for the browser tests | about 5 minutes | about 3 minutes (2 min 23 s in the first run) |
| Test runs that a server crash can fail | all 162 | 3 |

## What players will notice

Nothing.

## Risks

- **Losing a test by accident.** We will compare the full list of tests before and after.
- **The crash may come back.** The server program was already updated, but it is not proven that this fixed the crash. If it happens again, it can only affect the full-game test, and its log is now kept.
- **Testing on a developer's computer takes a little longer,** because the two kinds of test run one after the other there: 61 seconds against 56, measured once each.

## Success criteria

- Crashing the server on purpose fails only the full-game test.
- All 162 test runs are still there.
- The eight timing places pass even when every reply is slow.
- The new waiting time is measured on GitHub and reported next to the old one.

## Not included

- Removing any tests or screen sizes.
- Rerunning failed tests automatically, because that would hide real problems.
