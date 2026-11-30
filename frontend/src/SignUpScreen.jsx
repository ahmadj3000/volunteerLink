import { useState } from 'react'
import {
  signUp,
  confirmSignUp,
  resendSignUpCode,
  autoSignIn,
} from 'aws-amplify/auth'
import { Building2Icon, HandHeartIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Notice } from '@/components/bits'
import { cn } from '@/lib/utils'

// Self sign-up for volunteers and NGOs.
// The browser only sends custom:accountType ("volunteer" or "ngo").
// Group membership is decided server-side by the vl-post-confirmation
// Lambda, which never grants "admin". NGOs still need admin approval
// of their registration before they can post.
export default function SignUpScreen({
  initialEmail = '',
  startAtConfirm = false,
  onBack,
}) {
  const [step, setStep] = useState(startAtConfirm ? 'confirm' : 'details')
  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState('')
  const [accountType, setAccountType] = useState('volunteer')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function handleSignUp(event) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      const result = await signUp({
        username: email.trim(),
        password,
        options: {
          userAttributes: {
            email: email.trim(),
            'custom:accountType': accountType,
          },
          autoSignIn: true,
        },
      })
      setPassword('')
      if (result.nextStep.signUpStep === 'CONFIRM_SIGN_UP') {
        setStep('confirm')
        setMessage(`We emailed a 6-digit code to ${email.trim()}.`)
      } else if (result.nextStep.signUpStep === 'COMPLETE_AUTO_SIGN_IN') {
        await autoSignIn()
      }
    } catch (error) {
      setPassword('')
      setMessage(error.message || 'Sign-up failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleConfirm(event) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      const result = await confirmSignUp({
        username: email.trim(),
        confirmationCode: code.trim(),
      })
      if (result.nextStep.signUpStep === 'COMPLETE_AUTO_SIGN_IN') {
        // App.jsx's Hub 'signedIn' listener takes it from here.
        await autoSignIn()
      } else {
        // Came here from the sign-in page, so there's no stored password
        // for auto sign-in. Send them back to sign in normally.
        onBack('Email verified. Please sign in.')
      }
    } catch (error) {
      setMessage(error.message || 'Verification failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleResend() {
    setBusy(true)
    setMessage('')
    try {
      await resendSignUpCode({ username: email.trim() })
      setMessage(`New code sent to ${email.trim()}.`)
    } catch (error) {
      setMessage(error.message || 'Could not resend the code.')
    } finally {
      setBusy(false)
    }
  }

  const okMessage = message.startsWith('We emailed') || message.startsWith('New code sent')

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">{step === 'details' ? 'Create an account' : 'Verify your email'}</CardTitle>
        <CardDescription>
          {step === 'details'
            ? 'Volunteers can apply right away. NGOs post after an admin approves them.'
            : `Enter the 6-digit code sent to ${email.trim()}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-[15px]">
        {step === 'details' ? (
          <form className="grid gap-4" onSubmit={handleSignUp}>
            <div className="grid gap-2" role="group" aria-labelledby="account-type-label">
              <span id="account-type-label" className="text-sm font-medium">
                I am signing up as
              </span>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'volunteer', title: 'Volunteer', note: 'Find and apply to opportunities', icon: HandHeartIcon },
                  { value: 'ngo', title: 'NGO', note: 'Post opportunities after admin approval', icon: Building2Icon },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={accountType === option.value}
                    onClick={() => setAccountType(option.value)}
                    disabled={busy}
                    className={cn(
                      'flex flex-col items-start gap-1 rounded-[10px] border p-3 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50',
                      accountType === option.value ? 'border-primary bg-secondary' : 'hover:bg-muted',
                    )}
                  >
                    <option.icon className="size-4 text-primary" aria-hidden />
                    <span className="text-sm font-medium">{option.title}</span>
                    <span className="text-xs leading-snug text-muted-foreground">{option.note}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="signup-email">Email</Label>
              <Input
                id="signup-email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={busy}
                required
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="signup-password">Password</Label>
              <Input
                id="signup-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy}
                minLength={10}
                required
              />
              <p className="text-xs text-muted-foreground">
                At least 10 characters, including uppercase, lowercase, and a number.
              </p>
            </div>

            <Button type="submit" size="lg" disabled={busy}>
              {busy ? 'Please wait…' : 'Create account'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => onBack('')} disabled={busy}>
              Back to sign in
            </Button>
          </form>
        ) : (
          <form className="grid gap-4" onSubmit={handleConfirm}>
            <div className="grid gap-2">
              <Label htmlFor="signup-code">Code</Label>
              <Input
                id="signup-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                disabled={busy}
                required
              />
            </div>

            <Button type="submit" size="lg" disabled={busy}>
              {busy ? 'Please wait…' : 'Verify'}
            </Button>
            <Button type="button" variant="outline" onClick={handleResend} disabled={busy}>
              Resend code
            </Button>
            <Button type="button" variant="ghost" onClick={() => onBack('')} disabled={busy}>
              Back to sign in
            </Button>
          </form>
        )}

        {message && <Notice tone={okMessage ? 'success' : 'error'}>{message}</Notice>}
      </CardContent>
    </Card>
  )
}
