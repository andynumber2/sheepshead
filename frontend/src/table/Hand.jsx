import CardFace from '../ui/CardFace.jsx'

/**
 * A hand of cards in fixed places. A null slot is the gap of a played card.
 * legalIds: the cards that can be chosen now, or null when none is being chosen.
 */
export default function Hand({ slots, legalIds = null, lifted = [], suggestedIds = [], onTap }) {
  let className = 'hand'
  if (slots.length > 6) className += ' is-eight'
  return (
    <div className={className} style={{ '--slots': slots.length }}>
      {slots.map((id, i) => {
        if (!id) return <div key={`gap-${i}`} />
        if (!legalIds) return <CardFace key={id} id={id} />
        return (
          <CardFace
            key={id} id={id} onTap={onTap}
            lifted={lifted.includes(id)} dimmed={!legalIds.includes(id)} suggested={suggestedIds.includes(id)}
          />
        )
      })}
    </div>
  )
}
