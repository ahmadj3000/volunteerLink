import { useEffect, useState } from 'react'
import { fetchAuthSession, signOut } from 'aws-amplify/auth'
import { Hub } from 'aws-amplify/utils'
import {
  HashRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { AppShell } from '@/components/app-shell'
import { Notice } from '@/components/bits'
import { BootScreen } from '@/components/boot-screen'
import LoginScreen from './LoginScreen'
import Opportunities from './pages/malek/Opportunities'
import NgoDashboard from './pages/malek/NgoDashboard'
import AdminDashboard from './pages/malek/AdminDashboard'
import Applications from './pages/ahmad/Applications'
import Applicants from './pages/ahmad/Applicants'
import Profile from './pages/ahmad/Profile'
import Recommendations from './pages/tarek/Recommendations'
import VolunteerDashboard from './pages/tarek/VolunteerDashboard'
import OpportunityDetail from './pages/tarek/OpportunityDetail'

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
    return <BootScreen />
  }

  if (!session) {
    return (
      <>
        <LoginScreen sessionError={error} />
        <Toaster position="bottom-right" />
      </>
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

  const roles = { isVolunteer, isNgo, isAdmin }

  return (
    <HashRouter>
      <AppShell roles={roles} email={String(email)} groups={groups} busy={busy} onSignOut={logout}>
        {!groups.length && (
          <Notice>
            You’re signed in. Your account has no application role yet.
            Role-specific pages will appear once a role is assigned.
          </Notice>
        )}

        {error && <Notice tone="error">{error}</Notice>}

        <Routes>
          <Route path="/" element={
            isVolunteer ? <VolunteerDashboard /> : <Opportunities isVolunteer={isVolunteer} />
          } />
          <Route path="/explore" element={<Opportunities isVolunteer={isVolunteer} />} />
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
      </AppShell>
      <Toaster position="bottom-right" />
    </HashRouter>
  )
}
