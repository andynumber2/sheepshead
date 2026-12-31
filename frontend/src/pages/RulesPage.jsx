import Button from '../ui/Button.jsx'
import RulesContent from '../rules/RulesContent.jsx'
import { words } from '../lib/wording.js'

export default function RulesPage({ ruleId = null, onNavigate }) {
  return (
    <main className="page">
      <header className="page-head">
        <h1>{words.rules}</h1>
        <Button onClick={() => onNavigate('/lobby')}>{words.backToLobby}</Button>
      </header>
      <RulesContent ruleId={ruleId} />
    </main>
  )
}
