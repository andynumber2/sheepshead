# Bots wait before the first lead: Design for PMs

Issue: https://github.com/andynumber2/sheepshead/issues/257

## The problem

After each hand, players read a summary until they tap "Next hand". The next hand is already under way behind it. Bots can pick, call, and lead the first card while someone is still reading. Once that card is down, nobody can crack (double the stakes), so the reader loses a chance they never saw.

## What we are building

**Bots wait before they lead the first card. People never have to.** Leading quickly to stop a crack is part of the game, and stays that way.

- The table waits up to **30 seconds** for people who may still be reading the summary.
- Once a person is looking at the table, they get **10 seconds** to decide. Today it is 5.
- If someone cracks, the picker's side gets 10 seconds to answer with a recrack. Today they get whatever was left.
- Everyone sees how many seconds are left.
- If nobody can crack, there is no wait. Today bots pause for 5 seconds even then.

## Examples

| What happens | When the bot leads |
|---|---|
| One person is ready, the other closes the summary after 12 seconds | 10 seconds later, at 22 seconds |
| One person is ready, the other never closes the summary | at 30 seconds |
| You play alone with bots and read for 2 minutes | 10 seconds after you close the summary |
| Everyone has already picked or passed | at once |
| A person has the first lead, not a bot | whenever they like |

## Keeping the partner secret

The partner cannot crack, so the app must not treat them differently. The table waits for everyone who has not had their turn to pick or pass, which all players can see anyway. The countdown is shown to everyone.

## Writing it down

The app has other behavior that is neither a card rule nor bot strategy: how long a trick stays on the table, when a missing player can be replaced, when an abandoned game ends. Most of it is not in any permanent document. A new page, `docs/TABLE.md`, will describe all of it, including this wait.

## Risks

- **Some hands start later.** That is the price of the fair chance. 30 and 10 seconds are first guesses, to be adjusted after live play.
- **A bot that never leads** would block the hand. Tests cover every way the wait can end.

## Success criteria

- No bot leads while someone who could still crack may be reading, up to 30 seconds.
- A person can always lead at once.
- There is no wait when nobody can crack.
- The time left is visible and does not hint at the partner.
- `docs/TABLE.md` describes how the table behaves.

## Not included

- Any limit on how fast a person may lead.
- Changes to who may crack, or to scoring.
- Waiting for people later in the hand.
- The mobile app. It can use the same wait, but has to tell the server when its player is at the table.
