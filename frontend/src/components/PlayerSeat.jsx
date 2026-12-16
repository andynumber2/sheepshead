import { sortHand } from './Hand.jsx'

const CARD_BACK_SRC = '/cards/blue_back.png'
const BLITZ_BADGES = { black: 'Black', red: 'Red', johnny: 'Johnny' }

export default function PlayerSeat({
  player,
  isDealer,
  isPicker,
  isGoingAlone,
  isPartner,
  isYou,
  isGameAdmin,
  isActiveTurn,
  blitzType,
  dayScore,
  lifetimeScore,
  hand,
  showFaceUp,
  playableIds,
  suggestedIds,
  onCardClick,
  noOverlap,
  onCrack,
  onRecrack,
}) {
  if (!player) {
    return (
      <div className="player-seat" style={{ opacity: 0.4 }}>
        <div style={{ fontSize: '0.75rem' }}>Empty seat</div>
      </div>
    )
  }

  const formatScore = (n) => (n > 0 ? `+${n}` : String(n))

  return (
    <div className={`player-seat${isActiveTurn ? ' active-turn' : ''}${noOverlap ? ' player-seat-wide' : ''}`}>
      <div style={{ fontWeight: 600, fontSize: '0.9rem', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 3 }}>
        {player.username}
        {(player.bot_type === 'play' || !!player.stand_in) && <span className="badge badge-bot">BOT</span>}
        {isYou     && <span className="badge badge-you">you</span>}
        {isGameAdmin && <span className="badge badge-game-admin" aria-label="Game admin" />}
        {isDealer  && <span className="badge badge-dealer">D</span>}
        {isPicker && !isGoingAlone && <span className="badge badge-picker">picker</span>}
        {isGoingAlone && <span className="badge badge-alone">alone</span>}
        {isPicker && BLITZ_BADGES[blitzType] && (
          <span className={`badge badge-blitz-${blitzType}`}>{BLITZ_BADGES[blitzType]} Blitz</span>
        )}
        {isPartner && <span className="badge badge-partner">partner</span>}
        {onCrack   && (
          <button onClick={onCrack} style={{ fontSize: '0.6rem', padding: '1px 4px', lineHeight: 1.4, marginLeft: 2 }}>
            crack
          </button>
        )}
{onRecrack && (
          <button onClick={onRecrack} style={{ fontSize: '0.6rem', padding: '1px 4px', lineHeight: 1.4, marginLeft: 2 }}>
            recrack
          </button>
        )}
      </div>
      <div className="player-scores">
        D: {formatScore(dayScore ?? 0)}, L: {formatScore(lifetimeScore ?? 0)}
      </div>

      {hand && hand.length > 0 && (
        <div className={`mini-card-stack${noOverlap ? ' no-overlap' : ''}`}>
          {sortHand(hand.filter(c => !c.hidden)).concat(hand.filter(c => c.hidden)).map((card, i) => {
            const faceUp = showFaceUp && !card.hidden
            const playable = playableIds?.includes(card.id)
            const suggested = suggestedIds?.includes(card.id)
            let label = 'card'
            if (faceUp) label = card.id
            else if (card.isUnderCard) label = 'Under card'
            return (
              <img
                key={i}
                src={faceUp ? `/cards/${card.id}.png` : CARD_BACK_SRC}
                alt={label}
                className={`mini-card${playable ? ' mini-card-playable' : ''}${suggested ? ' card-suggested' : ''}`}
                onClick={playable ? () => onCardClick?.(card) : undefined}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}
