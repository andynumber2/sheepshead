import { scoreBreakdown, resolveLeaster, resolveSchwanzer } from './gameEngine.js'

/**
 * What a finished hand's result screen needs, worked out by the engine from the
 * replayed final state. Returns null for hands with no result to show (a
 * doubler or a misdeal).
 *
 * `points` belongs to the winners of a normal hand or leaster, and to the loser
 * of a schwanzer. The `times` of all stake reasons multiply to `stakes.total`.
 */
export function buildHandResult(variant, finalState) {
  if (variant === 'leaster') return leasterResult(finalState)
  if (variant === 'schwanzer') return schwanzerResult(finalState)
  if (variant === 'normal' && finalState.picker) return normalResult(finalState)
  return null
}

const NO_STAKES = { total: 1, reasons: [] }

function normalResult(state) {
  const breakdown = scoreBreakdown(state)
  const { pickerTeam, opponents, pickerTeamPoints, pickerWon } = breakdown
  let winnerIds = opponents
  let loserIds = pickerTeam
  let points = 120 - pickerTeamPoints
  if (pickerWon) {
    winnerIds = pickerTeam
    loserIds = opponents
    points = pickerTeamPoints
  }
  return {
    kind: 'normal', winnerIds, loserIds, points,
    pickerTeamWon: pickerWon,
    alone: !!state.goingAlone,
    stakes: { total: breakdown.multiplier, reasons: stakeReasons(state, breakdown) },
    brentRule: breakdown.brentRuleApplies,
    schwanzerPoints: null,
  }
}

function stakeReasons(state, breakdown) {
  let base = 'schneider'
  if (breakdown.baseMultiplier === 3) base = 'schwarz'
  let crack = 'crack'
  if (state.crackState === 'recracked') crack = 'recrack'
  return [
    { kind: base, times: breakdown.baseMultiplier },
    { kind: 'doubler', times: breakdown.doublerMultiplier },
    { kind: crack, times: breakdown.crackMultiplier },
    { kind: 'blitz', times: breakdown.blitzMultiplier },
    { kind: 'double_on_bump', times: breakdown.dobMultiplier },
  ].filter(r => r.times > 1)
}

// The engine's no-pick scoring writes to the log, so it gets its own copy.
function leasterResult(state) {
  const { winner, pointsByPlayer } = resolveLeaster(structuredClone(state))
  if (!winner) return null
  return {
    kind: 'leaster', winnerIds: [winner], loserIds: Object.keys(state.hands).filter(id => id !== winner),
    points: pointsByPlayer[winner], pickerTeamWon: null, alone: false,
    stakes: NO_STAKES, brentRule: false, schwanzerPoints: null,
  }
}

function schwanzerResult(state) {
  const { loser, pointsByPlayer } = resolveSchwanzer(structuredClone(state))
  return {
    kind: 'schwanzer', winnerIds: Object.keys(state.hands).filter(id => id !== loser), loserIds: [loser],
    points: pointsByPlayer[loser], pickerTeamWon: null, alone: false,
    stakes: NO_STAKES, brentRule: false, schwanzerPoints: pointsByPlayer,
  }
}
