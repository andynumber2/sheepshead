import Sheet from '../../ui/Sheet.jsx'
import Button from '../../ui/Button.jsx'
import { words } from '../../lib/wording.js'

/* global __GIT_HASH__ */
export default function AccountMenu({ user, onNavigate, onLogout, onClose }) {
  return (
    <Sheet title={user.username} closeLabel={words.backToLobby} onClose={onClose}>
      <div className="stack">
        <Button wide onClick={() => onNavigate('/rules')}>{words.rules}</Button>
        {!!user.is_admin && <Button wide onClick={() => onNavigate('/admin')}>{words.siteAdmin}</Button>}
        <Button wide onClick={onLogout}>{words.signOut}</Button>
        <p className="soft small">{words.build(__GIT_HASH__)}</p>
      </div>
    </Sheet>
  )
}
