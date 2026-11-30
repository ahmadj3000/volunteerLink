import { useEffect, useState } from 'react'
import { fetchAuthSession, signOut } from 'aws-amplify/auth'
import { Hub } from 'aws-amplify/utils'
import {
  HashRouter,
  NavLink,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom'
import LoginScreen from './LoginScreen'
import Opportunities from './pages/malek/Opportunities'
import NgoDashboard from './pages/malek/NgoDashboard'
import AdminDashboard from './pages/malek/AdminDashboard'
import Applications from './pages/ahmad/Applications'
import Applicants from './pages/ahmad/Applicants'
import Profile from './pages/ahmad/Profile'
import Recommendations from './pages/tarek/Recommendations'
import OpportunityDetail from './pages/tarek/OpportunityDetail'
import { Icon } from './ui'
import './App.css'

export default function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let revision = 0

    async function loadSession() {
      const current = ++revision
      try {
        const next = await fetchAuthSession()
        if (active && current === revision) {
          setSession(next.tokens ? next : null)
          setError('')
        }
      } catch {
        if (active && current === revision) {
          setSession(null)
          setError('Your session could not be restored. Please sign in again.')
        }
      } finally {
        if (active && current === revision) setLoading(false)
      }
    }

    const stop = Hub.listen('auth', ({ payload }) => {
      if (payload.event === 'signedIn') {
        void loadSession()
      } else if (
        payload.event === 'signedOut' ||
        payload.event === 'tokenRefresh_failure'
      ) {
        revision += 1
        if (active) {
          setSession(null)
          setLoading(false)
        }
      }
    })

    void loadSession()

    return () => {
      active = false
      stop()
    }
  }, [])

  async function logout() {
    setBusy(true)
    setError('')
    try {
      await signOut()
      setSession(null)
    } catch {
      setError('Could not sign out. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <div className="loading" role="status">Opening VolunteerLink…</div>
  }

  if (!session) {
    return (
      <LoginScreen sessionError={error} />
    )
  }

  const claims = session.tokens.accessToken.payload
  const rawGroups = claims['cognito:groups']
  const groups = Array.isArray(rawGroups) ? rawGroups : []
  const isAdmin = groups.includes('admin')
  const isNgo = groups.includes('ngo')
  const isVolunteer = groups.includes('volunteer')
  const email = session.tokens.idToken?.payload.email || 'Signed-in user'

  function restricted(allowed, page) {
    return allowed ? page : <Navigate to="/" replace />
  }

  const role = isAdmin ? 'admin' : isNgo ? 'NGO' : isVolunteer ? 'volunteer' : 'no role yet'
  const home = isNgo ? '/ngo' : isAdmin ? '/admin' : '/'

  return (
    <HashRouter>
      <div className="app-shell">
        <aside className="sidebar">
          <NavLink className="brand" to={home}>
            <span className="brand-mark">VL</span>
            <span>
              <span className="brand-name">VolunteerLink</span>
              <span className="brand-sub">Lebanon</span>
            </span>
          </NavLink>

          <nav aria-label="Main navigation">
            {isNgo && (
              <>
                <span className="nav-section">NGO workspace</span>
                <NavLink to="/ngo"><Icon name="dashboard" />NGO dashboard</NavLink>
                <NavLink to="/applicants"><Icon name="users" />Review applicants</NavLink>
              </>
            )}
            {isAdmin && (
              <>
                <span className="nav-section">Administration</span>
                <NavLink to="/admin"><Icon name="shield" />NGO approvals</NavLink>
              </>
            )}
            {isVolunteer && <span className="nav-section">Volunteer</span>}
            {!isVolunteer && <span className="nav-section">Browse</span>}
            <NavLink to="/" end><Icon name="compass" />Explore opportunities</NavLink>
            {isVolunteer && (
              <>
                <NavLink to="/recommendations"><Icon name="sparkles" />Recommended for you</NavLink>
                <NavLink to="/applications"><Icon name="file" />My applications</NavLink>
                <NavLink to="/profile"><Icon name="user" />My profile</NavLink>
              </>
            )}
          </nav>

          <div className="sidebar-footer">
            <div className="account">
              <span className="avatar">{String(email).slice(0, 1).toUpperCase()}</span>
              <span style={{ minWidth: 0 }}>
                <span className="account-email" title={String(email)}>{String(email)}</span>
                <span className="account-role">{role}</span>
              </span>
            </div>
            <button className="ghost small" onClick={logout} disabled={busy}>
              <Icon name="logout" size={15} />
              {busy ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </aside>

        <main className="workspace">
          {!groups.length && (
            <p className="notice">
              You’re signed in, but your account has no role yet.
              Role-specific pages will appear once a role is assigned.
            </p>
          )}

          {error && <p role="alert">{error}</p>}

          <Routes>
            <Route path="/" element={<Opportunities isVolunteer={isVolunteer} />} />
            <Route path="/opportunities/:opportunityId" element={
              <OpportunityDetail isVolunteer={isVolunteer} isNgo={isNgo} />
            } />
            <Route path="/recommendations" element={
              restricted(isVolunteer, <Recommendations />)
            } />
            <Route path="/applications" element={
              restricted(isVolunteer, <Applications />)
            } />
            <Route path="/profile" element={
              restricted(isVolunteer, <Profile />)
            } />
            <Route path="/ngo" element={
              restricted(isNgo, <NgoDashboard />)
            } />
            <Route path="/applicants" element={
              restricted(isNgo, <Applicants />)
            } />
            <Route path="/admin" element={
              restricted(isAdmin, <AdminDashboard />)
            } />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </HashRouter>
  )
}
