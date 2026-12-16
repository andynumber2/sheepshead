import './recap.css'

function isRed(cardId) {
  return cardId.endsWith('H') || cardId.endsWith('D')
}

export function CardStatic({ id }) {
  return <div className={`recap-card-static${isRed(id) ? ' red' : ''}`}>{id.replace(/([AKQJ]|10)([CDHS])/, '$1$2')}</div>
}

export default function BlindStrip({ blind, pickerBuried, label = 'Blind (picked up)' }) {
  if (!blind) return null
  return (
    <div className="recap-blind">
      <div className="group">
        <div className="label">{label}</div>
        <div className="cards">{blind.map(id => <CardStatic key={id} id={id} />)}</div>
      </div>
      {pickerBuried && pickerBuried.length > 0 && (
        <div className="group right">
          <div className="label">Picker buried</div>
          <div className="cards">{pickerBuried.map(id => <CardStatic key={id} id={id} />)}</div>
        </div>
      )}
    </div>
  )
}
