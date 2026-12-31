import { useState, useEffect, useRef } from 'react'
import { api } from './lib/api.js'
import LoginPage from './pages/LoginPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import LobbyPage from './pages/LobbyPage.jsx'
import GamePage from './pages/GamePage.jsx'
import AccountManagementPage from './pages/AccountManagementPage.jsx'
import AdminPanelPage from './pages/AdminPanelPage.jsx'
import RecapPage from './pages/RecapPage.jsx'
import DetailedReplayPage from './pages/DetailedReplayPage.jsx'
import RulesPage from './pages/RulesPage.jsx'
import { words } from './lib/wording.js'

function getRoute() {
  return window.location.hash.replace('#', '') || '/'
}

function parseRoute(route) {
  const replayMatch = route.match(/^\/recap\/(\d+)\/(\d+)\/replay(?:\?seq=(\d+))?$/)
  if (replayMatch) return { page: 'recap-replay', gameId: replayMatch[1], handNumber: replayMatch[2], seq: replayMatch[3] ? Number(replayMatch[3]) : null }
  const recapMatch = route.match(/^\/recap\/(\d+)\/(\d+)$/)
  if (recapMatch) return { page: 'recap', gameId: recapMatch[1], handNumber: recapMatch[2] }
  const gameMatch = route.match(/^\/game\/(\d+)$/)
  if (gameMatch) return { page: 'game', gameId: gameMatch[1] }
  const rulesMatch = route.match(/^\/rules(?:\/([a-z-]+))?$/)
  if (rulesMatch) return { page: 'rules', ruleId: rulesMatch[1] ?? null }
  if (route === '/register')           return { page: 'register' }
  if (route === '/lobby')              return { page: 'lobby' }
  if (route === '/admin')              return { page: 'admin' }
  if (route === '/account-management') return { page: 'account-management' }
  return { page: 'login' }
}

export default function App() {
  const [user, setUser]               = useState(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [route, setRoute]             = useState(getRoute())
  // Recap route a logged-out visitor asked for; used by the next login, then cleared.
  const pendingRouteRef               = useRef(null)

  useEffect(() => {
    const onHashChange = () => setRoute(getRoute())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    api.auth.me()
      .then(u => { setUser(u); setAuthChecked(true) })
      .catch(() => { setAuthChecked(true) })
  }, [])

  function navigate(path) {
    window.location.hash = path
  }

  async function handleLogout() {
    await api.auth.logout().catch(() => {})
    setUser(null)
    navigate('/login')
  }

  function handleLogin(u) {
    setUser(u)
    const target = pendingRouteRef.current || '/lobby'
    pendingRouteRef.current = null
    navigate(target)
  }

  if (!authChecked) {
    return <main className="game-page"><p>{words.loading}</p></main>
  }

  const { page, gameId, handNumber, seq, ruleId } = parseRoute(route)

  const isRecapPage = page === 'recap' || page === 'recap-replay'

  if (!user) {
    // Idempotent write, so StrictMode double rendering is harmless. Visits to
    // /login and /register keep the remembered route; any other page forgets it.
    if (isRecapPage) {
      pendingRouteRef.current = route
    } else if (page !== 'login' && page !== 'register') {
      pendingRouteRef.current = null
    }
    if (page === 'register') return <RegisterPage onLogin={handleLogin} />
    return <LoginPage onLogin={handleLogin} />
  }

  if (page === 'rules') {
    return <RulesPage ruleId={ruleId} onNavigate={navigate} />
  }

  if (page === 'recap') {
    return <RecapPage gameId={gameId} handNumber={handNumber} onNavigate={navigate} />
  }

  if (page === 'recap-replay') {
    return <DetailedReplayPage gameId={gameId} handNumber={handNumber} startSeq={seq} onNavigate={navigate} />
  }

  if (page === 'game' && gameId) {
    return <GamePage gameId={gameId} user={user} onNavigate={navigate} />
  }

  if (page === 'admin') {
    if (!user.is_admin) { navigate('/lobby'); return null }
    return <AdminPanelPage onNavigate={navigate} />
  }

  if (page === 'account-management') {
    if (!user.is_admin) { navigate('/lobby'); return null }
    return <AccountManagementPage currentUser={user} onNavigate={navigate} />
  }

  return <LobbyPage user={user} onNavigate={navigate} onLogout={handleLogout} />
}
