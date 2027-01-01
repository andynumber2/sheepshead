import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'

const JITTER_MS = 300   // a slow answer makes the time look this much longer

/**
 * The wait before a bot leads the first card. The server decides how long it is
 * (functions/api/_firstLead.js). This tells it when this player can see the
 * table, and keeps the moment the time is up.
 *
 * caughtUp - the player sees the newest hand, with nothing left to read first
 *
 * Returns:
 *  handNumber  - the hand this is about
 *  endsAt      - when the bot may lead, on this device's clock, or null without a wait
 *  waitsForYou - the server does not know yet that this player is at the table
 */
export function useFirstLead({ gameId, game, caughtUp, refresh }) {
  const [known, setKnown] = useState({ game: null, handNumber: null, endsAt: null })
  const sending = useRef(false)

  // Set during render, so that no timer is ever started with an old time.
  let current = known
  if (known.game !== game) {
    current = read(known, game, Date.now())
    setKnown(current)
  }
  const { handNumber, endsAt } = current
  const waitsForYou = !!game?.state?.firstLead?.waitsForYou

  useEffect(() => {
    if (!waitsForYou || !caughtUp || document.hidden || sending.current) return
    sending.current = true
    // Sent again for as long as the server still waits for this player, so a
    // message that was lost or came at the wrong moment cannot stop the game.
    api.games.action(gameId, 'at_table', { hand_number: handNumber })
      .then(refresh, () => {})
      .finally(() => { sending.current = false })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, caughtUp])

  return { handNumber, endsAt, waitsForYou }
}

function read(known, game, now) {
  const handNumber = game?.state?.handNumber ?? null
  const wait = game?.state?.firstLead
  if (!wait) return { game, handNumber, endsAt: null }
  let before = null
  if (known.handNumber === handNumber) before = known.endsAt
  return { game, handNumber, endsAt: nextEnd(before, wait.msLeft, now) }
}

// The server's time can go up as well as down: someone arrives late, or cracks.
function nextEnd(endsAt, msLeft, now) {
  const next = now + msLeft
  if (endsAt === null) return next
  if (msLeft === 0) return Math.min(endsAt, now)
  if (next < endsAt || next - endsAt > JITTER_MS) return next
  return endsAt
}
