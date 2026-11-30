import OwnOpportunities from './OwnOpportunities'
import { useEffect, useState } from 'react'
import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Loading, Notice, StatusBadge } from '@/components/bits'
import { PageHeader } from '@/components/page-header'
import { ngoApi } from '../../lib/ngo-api'

export default function NgoDashboard() {
  const [ngo, setNgo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    name: '',
    description: '',
    location: '',
    contactEmail: '',
  })

  useEffect(() => {
    let active = true

    ngoApi('/ngo/registration')
      .then((data) => {
        if (active) setNgo(data.ngo)
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  async function refresh() {
    setBusy(true)
    setError('')

    try {
      const data = await ngoApi('/ngo/registration')
      setNgo(data.ngo)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')

    try {
      const data = await ngoApi('/ngo/registration', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          contactEmail: form.contactEmail.trim(),
        }),
      })
      setNgo(data.ngo)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  function field(event) {
    const { name, value } = event.target
    setForm((previous) => ({ ...previous, [name]: value }))
  }

  const refreshButton = (
    <Button variant="outline" size="sm" onClick={refresh} disabled={loading || busy} className="w-fit">
      <RefreshCwIcon aria-hidden className={busy ? 'animate-spin' : undefined} />
      Refresh status
    </Button>
  )

  const orgCard = ngo && (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
          {ngo.name}
          <StatusBadge status={ngo.status} />
        </CardTitle>
        <CardDescription>
          {ngo.location}
          {ngo.contactEmail && <>, {ngo.contactEmail}</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-[15px]">
        <p className="text-sm whitespace-pre-wrap">{ngo.description}</p>
        {refreshButton}
      </CardContent>
    </Card>
  )

  if (loading) {
    return (
      <>
        <PageHeader title="Your organization" subtitle="NGO workspace" />
        <Loading variant="dashboard">Loading registration…</Loading>
      </>
    )
  }

  if (ngo?.status === 'approved') {
    return (
      <>
        <OwnOpportunities ngoName={ngo.name} aside={orgCard} />
        {error && <Notice tone="error">{error}</Notice>}
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={ngo ? ngo.name : 'Register your organization'}
        subtitle={ngo ? 'NGO workspace' : 'Register your organization for administrator review.'}
      />

      {error && <Notice tone="error">{error}</Notice>}

      {ngo ? (
        <div className="grid max-w-3xl gap-[15px]">
          {ngo.status === 'pending' && (
            <Notice>An administrator will review your registration.</Notice>
          )}
          {ngo.status === 'rejected' && (
            <Notice tone="error">Your registration was rejected. Contact an administrator.</Notice>
          )}
          {orgCard}
        </div>
      ) : !error ? (
        <Card className="max-w-3xl">
          <CardContent>
            <form onSubmit={submit} className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="n-name">Organization name</Label>
                  <Input id="n-name" name="name" value={form.name} onChange={field}
                    minLength={2} maxLength={120} required disabled={busy} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="n-location">Location in Lebanon</Label>
                  <Input id="n-location" name="location" value={form.location} onChange={field}
                    minLength={2} maxLength={120} required disabled={busy} />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="n-email">Organization contact email</Label>
                <Input id="n-email" type="email" name="contactEmail" value={form.contactEmail} onChange={field}
                  maxLength={254} autoComplete="email" required disabled={busy} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="n-description">Description</Label>
                <Textarea id="n-description" name="description" value={form.description} onChange={field}
                  minLength={10} maxLength={2000} rows={5} required disabled={busy} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="lg" disabled={busy}>
                  {busy ? 'Submitting…' : 'Submit registration'}
                </Button>
                {refreshButton}
              </div>
            </form>
          </CardContent>
        </Card>
      ) : (
        refreshButton
      )}
    </>
  )
}
