import HandRecap from '../components/recap/HandRecap.jsx'

export default function RecapPage({ gameId, handNumber, onNavigate }) {
  return <HandRecap gameId={gameId} handNumber={handNumber} onNavigate={onNavigate} />
}
