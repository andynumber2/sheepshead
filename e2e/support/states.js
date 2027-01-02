// Every table state in section 11 of the design, by name. Each returns the
// options for openGame, plus what to do on the page to reach the state.
import { FakeGame } from './fakeGame.js'
import { run } from './mockApi.js'

const PICK = { blind: 'QH 7C', hands: ['QC JD AD 10S KS 9H', 'QS JC 10D 9D KC 8H', 'QD 7D AC 9C KH 8S', 'JS 8D AH 10C 9S 7H', 'JH KD AS 10H 8C 7S'] }
const UNDER = { blind: 'QH 10D', hands: ['QC JD AD 10S KS 9D', 'QS JC 9H 8H KC 7C', 'QD 7D AC 9C KH 8S', 'JS 8D AH 10C 9S 7H', 'JH KD AS 10H 8C 7S'] }
const TEN = { blind: 'QH 7C', hands: ['QC AC AS AH KS 9H', 'QS JC 10D 9D KC 8H', 'QD 7D JD 9C KH 8S', 'JS 8D AD 10C 9S 7H', 'JH KD 10S 10H 8C 7S'] }
const KING = { blind: 'QH 7C', hands: ['AC AS AH 10C 10S 10H', 'QS JC 10D 9D KC 8H', 'QD 7D JD 9C KH 8S', 'JS 8D AD QC 9S 7H', 'JH KD KS 9H 8C 7S'] }
const BLITZ = { blind: '10S 7C', hands: ['QC QS JC JS JH 9H', 'QD 7D AC 9C KH 8S', 'QH JD 10D 9D KC 8H', 'KS 8D AH 10C 9S 7H', 'AD KD AS 10H 8C 7S'] }
const MISDEAL = { blind: '10D KD', hands: ['QC QS QH QD JC JS', '7C 8C 9C 7S 8S 9S', 'JH JD AD 9D 8D 7D', 'AC 10C KC AS 10S KS', 'AH 10H KH 9H 8H 7H'] }

const LONG = 'Bartholomew_Featherstonehaugh_Jr'   // 32 characters, the longest allowed
export const longNames = Object.fromEntries([0, 1, 2, 3, 4].map(seat => [seat, { username: `${LONG.slice(0, 31)}${seat}` }]))
const bots = { 1: { is_bot: 1, bot_type: 'play' }, 2: { is_bot: 1, bot_type: 'play' } }

const game = (options = {}) => {
  const g = new FakeGame({ deal: PICK, players: bots, ...options })
  g.alwaysPicks = 1
  return g
}
const bury = ['10S', 'KS']
const calling = (deal, cardIds, options) => game({ deal, ...options }).act('pick', 1).act('bury', 1, { cardIds })
const playing = options => calling(PICK, bury, options).act('call_ace', 1, { suit: 'C' })
// Kim, a bot, leads; Andy picked. The time stands still, so every size shows the same.
const waiting = (g, seconds) => { g.firstLead = { msLeft: seconds * 1000, waitsForYou: false }; return g }
const kimLeads = (players = bots) => {
  const withKim = { ...players, 4: { ...players[4], is_bot: 1, bot_type: 'play' } }
  return game({ dealerSeat: 3, players: withKim }).act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: bury }).act('call_ace', 1, { suit: 'C' })
}
const passAll = g => { for (let i = 0; i < 5; i++) g.act('pass', g.actor); return g }
const press = name => async page => { await page.getByRole('button', { name, exact: true }).click() }
const LONGEST_REFUSAL = 'You have no replaced seat to take back.'   // of the server's reasons, when a seat is not given back
// The card the bot played for this player is on the table, with a finished trick behind it.
const standInHasPlayed = g => g.state.tricks.length === 2 && g.state.currentTrick.some(p => p.userId === '1')
const watcher = { id: 99, username: 'Pat', is_admin: 0 }
const admin = { id: 1, username: 'Andy', is_admin: 1 }

// The page plays its player's last card by itself. If the test plays that card
// too, the page is late, and the made-up server, unlike the real one, answers
// with an error. So these start after it.
const ownLastCardPlayed = g => g.state.tricks.length === 5 && g.state.currentTrick.some(p => p.userId === '1')

// Lets the hand end while the page watches: the final trick, then the result.
const endHand = ({ seeResult }) => async (page, api) => {
  api.game.stepUntil(g => g.lastHand === 1)
  await run(page, 2100)
  await page.getByRole('status').filter({ hasText: /takes? it with/ }).waitFor()
  if (!seeResult) return
  await run(page, 1800)
  await page.locator('.table-cover').waitFor()
}

export const STATES = {
  'pick-your-turn': () => ({ game: game() }),
  'pick-not-your-turn': () => ({ game: game().act('pass', 1) }),
  'pick-with-blitz': () => ({ game: game({ deal: BLITZ, settings: { johnny_blitz: true } }) }),
  'pick-stakes-raised': () => ({ game: game({ multiplier: 2 }) }),
  'pick-long-names-blitz': () => ({ game: game({ deal: BLITZ, multiplier: 2, settings: { johnny_blitz: true }, players: longNames }) }),
  'bury': () => ({ game: game().act('pick', 1), then: async page => { await press('10 of spades')(page); await press('King of spades')(page) } }),
  'call-ace': () => ({ game: calling(PICK, bury) }),
  'call-ten': () => ({ game: calling(TEN, ['KS', '9H']) }),
  'call-king': () => ({ game: calling(KING, ['QH', '7C']) }),
  'call-under': () => ({ game: calling(UNDER, bury) }),
  'call-under-card': () => ({ game: calling(UNDER, bury), then: press('Call Ace of clubs Under') }),
  'call-alone': () => ({ game: calling(PICK, bury), then: press('Alone') }),
  'crack': () => {
    const g = game({ deal: PICK, dealerSeat: 0 })
    g.act('pick', 2)
    return { game: g.stepUntil(x => x.state.phase === 'playing') }
  },
  'crack-blitz-long-names': () => {
    const deal = { blind: '7D 8D', hands: ['AD KD 10S 9H 8C 7S', 'QC QS JD 7C 10H 9S', 'QD QH AH 9C KH 8S', 'JS JH JC 10C KS AS', '10D 9D KC 8H 7H AC'] }
    const g = new FakeGame({ deal, dealerSeat: 0, players: longNames }).act('blitz', 2, { type: 'black' }).act('bury', 2, { cardIds: ['10H', '9S'] })
    return { game: g.act('go_alone', 2) }
  },
  'crack-johnny-long-names': () => {
    const deal = { blind: '7D 8D', hands: ['AD KD 10S 9H 8C 7S', 'JC JS JH 7C 10H 9S', 'QD QH AH 9C KH 8S', 'QC QS JD 10C KS AS', '10D 9D KC 8H 7H AC'] }
    const g = new FakeGame({ deal, dealerSeat: 0, players: longNames, settings: { johnny_blitz: true } }).act('blitz', 2, { type: 'johnny' })
    return { game: g.act('bury', 2, { cardIds: ['10H', '9S'] }).act('call_ace', 2, { suit: 'C' }) }
  },
  'crack-countdown': () => {
    const g = game({ deal: PICK, dealerSeat: 0 }).act('pick', 2)
    return { game: waiting(g.stepUntil(x => x.state.phase === 'playing'), 8) }
  },
  'lead-countdown': () => ({ game: waiting(kimLeads(), 10) }),
  'lead-countdown-long-names': () => ({ game: waiting(kimLeads(longNames), 30) }),
  'recrack-countdown-long-names': () => ({ game: waiting(kimLeads(longNames).act('crack', 2), 30) }),
  'recrack': () => ({ game: playing().act('crack', 2) }),
  'lead': () => ({ game: playing(), then: press('Ace of diamonds') }),
  'follow-dimmed': () => {
    const g = game({ dealerSeat: 3 }).act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: bury }).act('call_ace', 1, { suit: 'C' })
    return { game: g.act('play_card', 5, { cardId: '10H' }) }
  },
  'middle': () => ({ game: playing().stepUntil(g => g.state.tricks.length === 2 && g.state.currentTrick.length === 3) }),
  'middle-long-names': () => ({ game: playing({ players: longNames, settings: { reveal_partner: true } }).stepUntil(g => g.state.tricks.length === 2 && g.state.currentTrick.length === 3) }),
  'under-card-in-hand': () => ({ game: calling(UNDER, bury).act('call_ace_under', 1, { suit: 'C', underCardId: '9D' }) }),
  'under-stakes-raised': () => ({ game: calling(UNDER, bury, { multiplier: 2 }).act('call_ace_under', 1, { suit: 'C', underCardId: '9D' }) }),
  'alone': () => ({ game: calling(PICK, bury).act('go_alone', 1) }),
  'under-card-played': () => ({ game: calling(UNDER, bury).act('call_ace_under', 1, { suit: 'C', underCardId: '9D' }).act('play_card', 1, { cardId: 'UNDER_CARD' }) }),
  'trick-held': () => ({
    game: playing().stepUntil(g => g.state.tricks.length === 1 && g.state.currentTrick.length === 4),
    then: async (page, api) => { api.game.step(); await run(page, 2100) },
  }),
  'final-trick': () => ({ game: playing().stepUntil(g => g.state.tricks.length === 5), then: endHand({ seeResult: false }) }),
  'result': () => ({ game: playing({ multiplier: 2 }).act('crack', 2).stepUntil(g => g.state.tricks.length === 5), then: endHand({ seeResult: true }) }),
  'result-long-names': () => ({ game: playing({ players: longNames, multiplier: 2 }).act('crack', 2).stepUntil(g => g.state.tricks.length === 5), then: endHand({ seeResult: true }) }),
  'leaster': () => ({ game: passAll(game({ settings: { no_pick_variant: 'leasters' } })) }),
  'leaster-announced': () => ({
    game: game({ settings: { no_pick_variant: 'leasters' } }),
    then: async (page, api) => { passAll(api.game); await run(page, 2100); await page.locator('.table-cover').waitFor() },
  }),
  'leaster-result': () => ({ game: passAll(game({ settings: { no_pick_variant: 'leasters' } })).stepUntil(ownLastCardPlayed), then: endHand({ seeResult: true }) }),
  'schwanzer-result': () => ({
    game: game({ settings: { no_pick_variant: 'schwanzers' } }),
    then: async (page, api) => { passAll(api.game); await run(page, 2100); await page.locator('.table-cover').waitFor() },
  }),
  'doubler': () => ({ game: game(), then: async (page, api) => { passAll(api.game); await run(page, 2100); await page.locator('.table-cover').waitFor() } }),
  'pick-suggested': () => ({
    game: game(),
    then: async page => {
      await press('Menu')(page)
      await page.getByLabel(/Show Bot Suggestion/).check()
      await press('Back to the table')(page)
    },
  }),
  'misdeal-waiting': () => { const g = game({ deal: MISDEAL }); g.misdealSeconds = 7; return { game: g } },
  'misdeal-long-names': () => ({ game: game({ deal: MISDEAL, players: longNames }) }),
  'stand-in-for-you': () => ({ game: playing({ players: { 0: { stand_in: 'replaced' } } }) }),
  'stand-in-has-played': () => ({ game: playing({ players: { 0: { stand_in: 'replaced' } } }).act('play_card', 1, { cardId: 'AD' }) }),
  'stand-in-mid-hand': () => ({ game: playing({ players: { 0: { stand_in: 'replaced' } } }).stepUntil(standInHasPlayed) }),
  'stand-in-not-taken-back': () => ({
    game: playing({ players: { 0: { stand_in: 'replaced' } } }).stepUntil(standInHasPlayed),
    then: async (page, api) => {
      api.game.failNext = { status: 400, error: LONGEST_REFUSAL }
      await press('Take my seat back')(page)
      await page.getByText(LONGEST_REFUSAL).waitFor()
    },
  }),
  'stand-in-for-others': () => ({ game: playing({ players: { 3: { stand_in: 'left' } } }).act('play_card', 1, { cardId: 'AD' }) }),
  'absent-player': () => ({ game: playing({ players: { 1: { can_be_replaced: true }, 4: { can_be_replaced: true } } }).act('play_card', 1, { cardId: 'AD' }) }),
  'spectating': () => ({ user: watcher, game: playing().stepUntil(g => g.state.tricks.length === 1 && g.state.currentTrick.length === 2) }),
  'test-mode': () => ({ user: admin, game: playing({ settings: { is_test_mode: true } }).act('play_card', 1, { cardId: 'AD' }) }),
  'test-mode-crack': () => ({ user: admin, game: playing({ settings: { is_test_mode: true } }) }),
  'test-mode-bury': () => ({ user: admin, game: game({ settings: { is_test_mode: true } }).act('pass', 1).act('pick', 2) }),
  'connection-lost': () => ({ game: playing(), then: async (page, api) => { api.offline = true; await run(page, 2100) } }),
  'stakes-explained': () => ({ game: playing({ multiplier: 2 }).act('crack', 2), then: async page => { await page.locator('.top-stakes button').click() } }),
}
