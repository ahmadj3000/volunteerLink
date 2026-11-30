import { useEffect, useState } from 'react'
import {
  signIn,
  signOut,
  confirmSignIn,
  fetchAuthSession,
} from 'aws-amplify/auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Notice } from '@/components/bits'
import SignUpScreen from './SignUpScreen'

// Left brand panel shared by sign-in and sign-up.
export function AuthLayout({ children }) {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[1.1fr_1fr]">
      <section className="band-texture hidden flex-col justify-between p-10 text-band-foreground lg:flex">
        <p className="text-xl font-semibold tracking-[-0.01em]">VolunteerLink</p>
        <div className="max-w-md">
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-[-0.02em]">Your time can make a difference.</h1>
          <p className="mt-3 text-band-foreground/80">
            Connect with local NGOs across Lebanon and put your skills where they are needed.
          </p>
        </div>
        <p className="text-sm text-band-foreground/70">Connecting volunteers and NGOs across Lebanon.</p>
      </section>
      <section className="flex items-center justify-center p-[15px] md:p-10">{children}</section>
    </div>
  )
}

export default function LoginScreen({ sessionError = '' }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [signedIn, setSignedIn] = useState(false)
  const [checkingSession, setCheckingSession] = useState(true)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [needsNewPassword, setNeedsNewPassword] = useState(false)
  // 'signin' | 'signup' | 'confirm' (unverified user trying to sign in)
  const [mode, setMode] = useState('signin')

  useEffect(() => {
    let active = true

    async function restoreSession() {
      try {
        const session = await fetchAuthSession()

        if (active) {
          setSignedIn(Boolean(session.tokens?.accessToken))
        }
      } catch {
        if (active) {
          setSignedIn(false)
          setMessage(
            'Could not restore your session. Please sign in again.'
          )
        }
      } finally {
        if (active) {
          setCheckingSession(false)
        }
      }
    }

    restoreSession()

    return () => {
      active = false
    }
  }, [])

  async function handleLogin(event) {
    event.preventDefault()
    setBusy(true)
    setMessage('')

    try {
      const result = needsNewPassword
        ? await confirmSignIn({ challengeResponse: password })
        : await signIn({
            username: email.trim(),
            password,
          })

      setPassword('')

      if (result.isSignedIn) {
        setSignedIn(true)
        setNeedsNewPassword(false)
      } else if (
        result.nextStep.signInStep ===
        'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED'
      ) {
        setNeedsNewPassword(true)
        setMessage(
          'Choose a permanent password: at least 10 characters, including uppercase, lowercase, and a number.'
        )
      } else if (result.nextStep.signInStep === 'CONFIRM_SIGN_UP') {
        setMode('confirm')
      } else {
        setMessage(
          `Additional sign-in step: ${result.nextStep.signInStep}`
        )
      }
    } catch (error) {
      setPassword('')
      if (error.name === 'UserNotConfirmedException') {
        setMode('confirm')
        return
      }
      setMessage(error.message || 'Sign-in failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleLogout() {
    setBusy(true)
    setMessage('')

    try {
      await signOut()
      setSignedIn(false)
      setNeedsNewPassword(false)
      setPassword('')
    } catch (error) {
      setMessage(error.message || 'Sign-out failed.')
    } finally {
      setBusy(false)
    }
  }

  const title = checkingSession
    ? 'VolunteerLink'
    : signedIn
      ? 'You’re signed in'
      : needsNewPassword
        ? 'Set your password'
        : 'Sign in'

  if (!checkingSession && !signedIn && mode !== 'signin') {
    return (
      <AuthLayout>
        <SignUpScreen
          initialEmail={email}
          startAtConfirm={mode === 'confirm'}
          onBack={(note) => {
            setMode('signin')
            setMessage(note)
          }}
        />
      </AuthLayout>
    )
  }

  return (
    <AuthLayout>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>Connecting volunteers and NGOs across Lebanon.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-[15px]">
          {sessionError && <Notice tone="error">{sessionError}</Notice>}

          {checkingSession ? (
            <p role="status" className="text-sm text-muted-foreground">Checking your session…</p>
          ) : signedIn ? (
            <Button type="button" variant="outline" onClick={handleLogout} disabled={busy}>
              {busy ? 'Signing out…' : 'Sign out'}
            </Button>
          ) : (
            <form onSubmit={handleLogin} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="signin-email">Email</Label>
                <Input
                  id="signin-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={busy || needsNewPassword}
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="signin-password">{needsNewPassword ? 'New password' : 'Password'}</Label>
                <Input
                  id="signin-password"
                  type="password"
                  autoComplete={needsNewPassword ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                  minLength={needsNewPassword ? 10 : undefined}
                  required
                />
              </div>

              <Button type="submit" size="lg" disabled={busy} className="mt-1">
                {busy ? 'Please wait…' : needsNewPassword ? 'Save password' : 'Sign in'}
              </Button>

              {!needsNewPassword && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setMessage('')
                    setMode('signup')
                  }}
                  disabled={busy}
                >
                  Create an account
                </Button>
              )}
            </form>
          )}

          {message && (
            <Notice tone={needsNewPassword ? 'warning' : message.startsWith('Email verified') ? 'success' : 'error'}>
              {message}
            </Notice>
          )}
        </CardContent>
      </Card>
    </AuthLayout>
  )
}
