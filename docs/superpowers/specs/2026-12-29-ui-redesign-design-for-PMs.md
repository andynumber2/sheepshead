# UI Redesign: Design for PMs

**Issue:** [#220](https://github.com/andynumber2/sheepshead/issues/220)
**Try the table:** https://claude.ai/artifact/ScEUqjNpEww4T1hcamxbtC

## What and why

Every screen of the web app gets replaced with one clean design. Today it breaks on different screen sizes, things jump around during play, and it is not really usable on a phone. About half of players are expected on phones.

It stays a website. Game rules, scoring, and bots do not change.

## The rules we design by

1. Function first. Looks are a bonus.
2. If you don't need it for your next play, it goes in the menu.
3. Look away for 10 seconds, look back, and the table tells you what happened.
4. Nothing moves or resizes during play.

## What you already decided

- Round table with everyone in their real seat order. An oval that stretches to fit the screen.
- Two rows of cards on a phone, with today's card art.
- Tap to lift a card, tap again to play it.
- No face-down cards for other players.

## What is new

| Screen | What changes |
|---|---|
| **End of a hand** | Today the next hand is dealt instantly and you never really see the result. Now a result panel stays up until you tap "Next hand". Other players are not held up. |
| **Seats** | Each player shows "Today" and their score (plus "Lifetime" on desktop), and every mark that applies: Picker, Partner, Dealer, Admin. Bots have a shaded name box. Hovering over it says "Bot player", and the scores list says "(bot)" after the name. |
| **Menu** | Game options are listed right in it, then scores for this game, today, and lifetime. History, leave, and admin are below. On desktop, options and scores are always on screen. |
| **Watching a game** | You see the real table with all five players, and nobody's hand. Today it is empty. |
| **Lobby** | Your own game is at the top. Each game shows only the options that are unusual. |
| **Waiting room** | Shows the table with open seats. |
| **Creating a game** | Two basic options up front. The four house rules are tucked in a closed section. |
| **Rules page** | A readable explanation of each house rule, linked from the options. |
| **Hand recap** | Same content, readable on a phone without scrolling sideways. |
| **Sign in and admin pages** | Same functions, new look. |

## Calls I made for you

Tell me which ones you want changed. Silence means yes.

1. The result panel waits for you. If it becomes your turn, its button says so.
2. A finished trick stays on the table for 1.7 seconds. It is 1 second today. This is a first guess to tune once you play it live.
3. The status line tells you how many points were in the trick.
4. Bug fix: a picker or partner who leads the first trick can now see the Recrack button. Today it is hidden from them.
5. Recaps and history open over the table, not in a new tab. Leaving the page for two minutes lets others replace you with a bot.
6. A phone held sideways shows "Turn your phone upright". A sideways layout can be added later.
7. Any raised stakes show as one "×N" marker. Tap it to see why.
8. "Replace with bot" shows at the absent player's seat, not only in the menu.
9. Admin pages get the new look and no extra design time.
10. The new screens replace the old ones all at once, with no switch between them.
11. Two small server additions: details for the result panel, and a list of finished hands. No database change.

## Wording

Includes your first round of edits. They all live in one place, so later edits are easy too.

| Moment | Text |
|---|---|
| Your turn to pick | "Pick the blind?" with "Pass" and "Pick" |
| Burying | "Tap 2 cards to bury", then "Bury 10♠ and K♠" |
| Calling | "Call your partner" and "The holder of the called ace is your partner" (or "called 10", "called king") |
| Going alone | "Alone", then "Play alone against all four?" |
| Under call, choosing the ace | "Call an ace" and "You hold no fail card of any callable suit. Place an under card and call Under:" with "A♣ Under" on each button |
| Under call, choosing the card | "Place an under card for A♣ Under" and "Choose any card to place face-down as the under card. It has no power; it must be played when the called suit is led." |
| Under call, confirming | "Confirm" and "Back" |
| The under card in your hand and on the table | No text. It shows the back of a card. Screen readers say "Under card" |
| Under call in the play history | "Andy called A♣ and placed a card under." Nothing is shown when the card is played |
| Your turn to play | "Your turn" |
| Someone else's turn | "Emma's turn" |
| Trick won | "Emma takes it with Q♠, 26 points" |
| You won and lead | "You took 26 points. Your lead" |
| You may crack | "Emma picked and called A♣. Crack?", "Emma picked with a Black Blitz and called A♣. Crack?", "Emma picked and is playing alone. Crack?", or "Emma picked alone with a Black Blitz. Crack?" |
| Crack | "Crack (×2)" and "Recrack (×4)" |
| Last trick button on a phone | "Last: Emma, 26" |
| Last trick, opened | "Emma led 9♥. Sofia took it with 9♦, 14 points" |
| Hand result | "You and Oliver won with 84 points" |
| After the result | "Next hand", or "Next hand: your turn" |
| Everyone passed, Doublers | "Everyone passed" and "The next hand is a doubler: stakes ×2", with "Next hand" |
| Everyone passed, Leasters | "Everyone passed" and "Leaster: fewest points wins", with "Done" |
| Bot has your seat | "A bot is playing for you" with "Take my seat back" |
| Watching | "You are watching" |
| Connection lost | "Connection lost. Trying again" |

## Not in this round

- Spectators sitting down in an open seat, a spectator limit, and six players with the dealer sitting out. The design leaves room for them.
- Google sign-in. The sign-in screen leaves room for it.
- Choosing a card deck style.
- An app store app. The rules, server, layouts, and wording can be reused for one. The screens would be rebuilt.

## How we know it worked

1. You can play a whole hand on your phone without scrolling, zooming, or opening the menu.
2. Nothing moves during a hand, checked automatically at eight screen sizes.
3. The table passes the look-away test.
4. Everything people can do today, they can still do.
5. You have played it on your own phone and computer before it is merged.
