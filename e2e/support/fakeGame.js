// A game server in memory, for browser tests. It runs the real engine, the real
// player view, and the real recap, so a test can open any point in a hand
// without a database. Only the plumbing around the rules is fake.
import {
  dealHand, detectBlitzes, findMisdeal, pick, blitz, pass, bury, callAce, callAceUnder, callTen, callKing, goAlone,
  crack, recrack, playCard, setupLeaster, resolveLeaster, resolveSchwanzer, getPlayerView, currentPlayer,
} from '../../shared/gameEngine.js'
import { decidePick, decideBury, decideCall, decidePlay } from '../../shared/botStrategy.js'
import { buildHandDigest } from '../../shared/recapDigest.js'
import { readSettings } from '../../shared/gameSettings.js'

export const NAMES = ['Andy', 'Emma', 'Oliver', 'Sam', 'Kim']
const DEFAULTS = { no_pick_variant: 'doublers', reveal_partner: false, double_on_bump: true, johnny_blitz: false, misdeal: true, brent_rule: true, is_test_mode: false }

const card = id => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) })
const cards = text => text.split(' ').map(card)

const APPLY = {
  pick: (s, u) => pick(s, u),
  pass: (s, u) => pass(s, u),
  blitz: (s, u, p) => blitz(s, u, p.type),
  bury: (s, u, p) => bury(s, u, p.cardIds),
  call_ace: (s, u, p) => callAce(s, u, p.suit),
  call_ace_under: (s, u, p) => callAceUnder(s, u, p.suit, p.underCardId),
  call_ten: (s, u, p) => callTen(s, u, p.suit),
  call_king: (s, u, p) => callKing(s, u, p.suit),
  go_alone: (s, u) => goAlone(s, u),
  crack: (s, u) => crack(s, u),
  recrack: (s, u) => recrack(s, u),
  play_card: (s, u, p) => playCard(s, u, p.cardId),
}

export class FakeGame {
  /**
   * deal: { blind: 'QC QS', hands: [five strings of six cards] } or null for random.
   * Later hands use the same cards, unless `nextDeal` is set.
   * players: patches by seat, such as { 1: { username: 'x', is_bot: true } }.
   */
  constructor({ deal = null, dealerSeat = 4, settings = {}, players = {}, adminSeat = 0, name = "Andy's game", handNumber = 1, multiplier = 1 } = {}) {
    this.id = 7
    this.name = name
    this.status = 'active'
    this.settings = { ...DEFAULTS, ...settings }
    this.adminSeat = adminSeat
    this.players = NAMES.map((username, seat) => ({
      seat, user_id: seat + 1, username, is_bot: 0, bot_type: null, stand_in: null, leave_after_hand: false,
      can_be_replaced: false, score: [4, -2, 1, -5, 2][seat], day_score: [7, -3, 2, -8, 2][seat], lifetime_score: [42, -15, 8, -31, -4][seat],
      ...(players[seat] ?? {}),
    }))
    this.done = new Map()   // hand number -> { actions, variant, scores }
    this.sent = []          // every action a client sent
    this.failNext = null    // { status, error } for the next action
    this.sameDeal = deal
    this.deal(deal, { dealerSeat, handNumber, multiplier })
  }

  get ids() { return this.players.map(p => String(p.user_id)) }

  deal(deal, { dealerSeat, handNumber, multiplier, log = [], lastTrick = [] }) {
    const options = { johnnyBlitz: this.settings.johnny_blitz, misdeal: this.settings.misdeal }
    let state = dealHand(this.ids, dealerSeat, handNumber, multiplier, options)
    if (deal) {
      state.blind = cards(deal.blind)
      this.ids.forEach((id, i) => { state.hands[id] = cards(deal.hands[i]) })
      state.potentialBlitzes = detectBlitzes(this.ids, state.hands, options)
      const misdealt = this.settings.misdeal ? findMisdeal(this.ids, state.hands) : null
      state.phase = misdealt ? 'misdeal' : 'picking'
      state.misdeal = misdealt ? { userId: misdealt } : null
    }
    const { reveal_partner, double_on_bump, brent_rule } = this.settings
    state = { ...state, reveal_partner, double_on_bump, brent_rule, log: [...log], lastTrick }
    this.state = state
    this.firstLead = null   // what the server says about the wait before a bot's first lead
    this.actions = [{ seq: 0, type: 'deal', user_id: null, payload_json: JSON.stringify(state) }]
  }

  // Starts a wait that runs down with the clock. Set `firstLead` by hand for one that stands still.
  waitForFirstLead(ms, { waitsForYou = false } = {}) {
    const end = Date.now() + ms
    this.firstLead = { get msLeft() { return Math.max(0, end - Date.now()) }, waitsForYou }
    return this
  }

  // The player this page belongs to has reached the table.
  atTable() {
    if (this.firstLead?.waitsForYou) this.waitForFirstLead(10000)
  }

  // The player who must act, or null.
  get actor() {
    const s = this.state
    if (s.phase === 'picking') return s.pickOrder[s.pickIndex]
    if (s.phase === 'burying' || s.phase === 'calling') return s.picker
    if (s.phase === 'playing') return currentPlayer(s)
    return null
  }

  act(type, userId, payload = {}) {
    this.record(type, userId, payload)
    this.state = APPLY[type](this.state, String(userId), payload)
    if (this.state.phase === 'no_pick') this.nobodyPicked()
    if (this.state.phase === 'scoring') this.finish()
    return this
  }

  record(type, userId, payload) {
    this.actions.push({ seq: this.actions.length, type, user_id: userId && String(userId), payload_json: JSON.stringify(payload) })
  }

  nobodyPicked() {
    const { no_pick_variant } = this.settings
    if (no_pick_variant === 'leasters') {
      this.record('setup_leaster', null, null)
      this.state = setupLeaster(this.state)
      return
    }
    if (no_pick_variant === 'schwanzers') {
      this.state.scores = resolveSchwanzer(this.state).scores
      this.record('schwanzer_score', null, null)
      this.finish('schwanzer')
      return
    }
    const multiplier = this.state.doublerMultiplier * 2
    this.state.log.push(`Doubler! Stakes are now ×${multiplier}.`)
    this.close('no_pick', {}, { multiplier })
  }

  finish(variant = this.state.isLeaster ? 'leaster' : 'normal') {
    if (variant === 'leaster') this.state.scores = resolveLeaster(this.state).scores
    for (const p of this.players) {
      const delta = this.state.scores[String(p.user_id)] ?? 0
      p.score += delta
      p.day_score += delta
      p.lifetime_score += delta
    }
    this.close(variant, this.state.scores, { multiplier: 1 })
  }

  close(variant, scores, { multiplier, sameDealer = false }) {
    const s = this.state
    this.done.set(s.handNumber, { actions: this.actions, variant, scores })
    this.lastHand = s.handNumber
    const dealerSeat = sameDealer ? s.dealerSeat : (s.dealerSeat + 1) % 5
    if (this.pauseAfterHand) {
      this.status = 'waiting'
      this.pausedAt = { dealerSeat }
      return
    }
    this.deal(this.nextDeal ?? this.sameDeal, {
      dealerSeat, handNumber: s.handNumber + 1, multiplier, lastTrick: s.lastTrick,
      log: [...s.log, `--- Hand ${s.handNumber} complete ---`],
    })
    this.nextDeal = null
  }

  redeal() {
    this.close('misdeal', {}, { multiplier: this.state.doublerMultiplier, sameDealer: true })
  }

  // The next player acts the way a bot would.
  step() {
    const uid = this.actor
    const view = getPlayerView(this.state, uid)
    switch (this.state.phase) {
      case 'picking': return this.act(this.wantsToPick(view, uid) ? 'pick' : 'pass', uid)
      case 'burying': return this.act('bury', uid, { cardIds: decideBury(view, uid) })
      case 'calling': {
        const d = decideCall(view, uid)
        if (d.type === 'alone') return this.act('go_alone', uid)
        if (d.type === 'ace_under') return this.act('call_ace_under', uid, { suit: d.suit, underCardId: d.underCardId })
        return this.act(`call_${d.type}`, uid, { suit: d.suit })
      }
      case 'playing': return this.act('play_card', uid, { cardId: decidePlay(view, uid) })
      default: throw new Error(`nothing to do in phase ${this.state.phase}`)
    }
  }

  // With `alwaysPicks` set, that player picks every hand and nobody else does.
  wantsToPick(view, uid) {
    if (this.alwaysPicks) return uid === String(this.alwaysPicks)
    return decidePick(view, uid)
  }

  stepUntil(done, limit = 80) {
    for (let i = 0; i < limit; i++) {
      if (done(this)) return this
      this.step()
    }
    throw new Error('stepUntil: never happened')
  }

  // GET /api/games/:id as `userId` sees it.
  response(userId, { isAdmin = false } = {}) {
    const uid = String(userId)
    let state = null
    if (this.status === 'active') {
      state = this.settings.is_test_mode && isAdmin ? structuredClone(this.state) : getPlayerView(this.state, uid)
      state.firstLead = this.firstLead && { ...this.firstLead }
      if (state.misdeal) state.misdeal = { ...state.misdeal, secondsLeft: this.misdealSeconds ?? 0 }
    }
    const adminId = this.players[this.adminSeat]?.user_id ?? null
    return {
      id: this.id, name: this.name, status: this.status, is_admin: String(adminId) === uid, admin_user_id: adminId,
      last_hand_number: this.lastHand ?? null, settings: readSettings(this.settings),
      players: this.players.filter(p => p.username).map(p => ({ ...p, is_game_admin: p.user_id === adminId })),
      state,
    }
  }

  digest(handNumber) {
    const { actions, variant, scores } = this.done.get(handNumber)
    const digest = buildHandDigest(actions, this.recapPlayers(), scores, variant)
    return { ...digest, gameId: this.id, startedAt: '2026-12-29 20:00:00', completedAt: '2026-12-29 20:05:00' }
  }

  recapPlayers() {
    return this.players.map(p => ({ userId: String(p.user_id), username: p.username, seat: p.seat, isBot: !!p.is_bot }))
  }

  history() {
    const hands = [...this.done.keys()].sort((a, b) => b - a).map(handNumber => {
      const { variant, result, completedAt } = this.digest(handNumber)
      return { handNumber, variant, completedAt, players: this.recapPlayers(), result }
    })
    return { hands, more: false }
  }

  replay(handNumber) {
    return {
      actions: this.done.get(handNumber).actions.map(a => ({
        seq: a.seq, type: a.type, userId: a.user_id, payload: a.payload_json ? JSON.parse(a.payload_json) : null, createdAt: '2026-12-29 20:00:00',
      })),
    }
  }
}
