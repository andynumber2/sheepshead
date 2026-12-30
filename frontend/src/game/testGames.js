// Game states for tests, played by the real engine through the same fake server
// the browser tests use.
export { FakeGame, NAMES } from '../../../e2e/support/fakeGame.js'

// Seat 0 (user 1) picks first and holds a clubs fail card, no aces.
export const PICK_DEAL = {
  blind: 'QH 7C',
  hands: ['QC JD AD 10S KS 9H', 'QS JC 10D 9D KC 8H', 'QD 7D AC 9C KH 8S', 'JS 8D AH 10C 9S 7H', 'JH KD AS 10H 8C 7S'],
}
// Seat 0 holds only trump after burying 10S and KS, so every call is Under.
export const UNDER_DEAL = {
  blind: 'QH 10D',
  hands: ['QC JD AD 10S KS 9D', 'QS JC 9H 8H KC 7C', 'QD 7D AC 9C KH 8S', 'JS 8D AH 10C 9S 7H', 'JH KD AS 10H 8C 7S'],
}
// Seat 0 holds the three fail aces: a ten call.
export const TEN_DEAL = {
  blind: 'QH 7C',
  hands: ['QC AC AS AH KS 9H', 'QS JC 10D 9D KC 8H', 'QD 7D JD 9C KH 8S', 'JS 8D AD 10C 9S 7H', 'JH KD 10S 10H 8C 7S'],
}
// Seat 0 holds the three fail aces and tens: a king call.
export const KING_DEAL = {
  blind: 'QH 7C',
  hands: ['AC AS AH 10C 10S 10H', 'QS JC 10D 9D KC 8H', 'QD 7D JD 9C KH 8S', 'JS 8D AD QC 9S 7H', 'JH KD KS 9H 8C 7S'],
}
