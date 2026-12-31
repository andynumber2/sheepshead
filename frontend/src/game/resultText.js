// Puts a hand's result into words. The server decided the result; nothing is
// worked out here beyond the order of names.
import { words, listNames } from '../lib/wording.js'

const nameIn = (players, viewerId) => id => {
  if (id === viewerId) return words.you
  return players.find(p => p.userId === id)?.username ?? id
}

function names(ids, players, viewerId) {
  const viewerFirst = [...ids].sort((a, b) => Number(b === viewerId) - Number(a === viewerId))
  return listNames(viewerFirst.map(nameIn(players, viewerId)))
}

const isAloneWin = result => result.alone && result.pickerTeamWon

export function resultHeadline(result, players, viewerId) {
  if (result.kind === 'schwanzer') {
    const loser = result.loserIds[0]
    if (loser === viewerId) return words.youLostSchwanzer(result.points)
    return words.lostSchwanzer(nameIn(players, viewerId)(loser), result.points)
  }
  const winners = names(result.winnerIds, players, viewerId)
  if (result.kind === 'leaster') return words.wonLeaster(winners, result.points)
  if (isAloneWin(result)) return words.wonAlone(winners, result.points)
  return words.won(winners, result.points)
}

export function resultReasons(result) {
  const lines = result.stakes.reasons.map(r => words.reason(words.reasons[r.kind], r.times))
  if (result.brentRule) lines.push(words.brentRulePays)
  return lines
}

// Everyone's Schwanzer points, highest first, so it is plain how close it was.
// On a tie the player who lost comes first.
export function schwanzerRanking(result, players, viewerId) {
  const isLoser = id => Number(result.loserIds.includes(id))
  return players
    .map(p => ({ userId: p.userId, name: nameIn(players, viewerId)(p.userId), points: result.schwanzerPoints[p.userId] }))
    .sort((a, b) => b.points - a.points || isLoser(b.userId) - isLoser(a.userId))
}

export function historyLine({ handNumber, variant, players, result }, viewerId) {
  if (variant === 'no_pick') return words.handPassed(handNumber)
  if (variant === 'misdeal') return words.handMisdeal(handNumber)
  if (!result) return words.handUnknown(handNumber)
  if (result.kind === 'schwanzer') {
    const [loser, second] = schwanzerRanking(result, players, viewerId)
    return words.handSchwanzer(handNumber, loser.name, loser.points, second.name, second.points)
  }
  const winners = names(result.winnerIds, players, viewerId)
  if (result.kind === 'leaster') return words.handLeaster(handNumber, winners, result.points)
  if (isAloneWin(result)) return words.handAlone(handNumber, winners, result.points)
  return words.handWon(handNumber, winners, result.points)
}
