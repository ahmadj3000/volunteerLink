import { useEffect, useState } from 'react'
import { BadgeCheckIcon, BadgeXIcon, HourglassIcon, RefreshCwIcon, Building2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Empty, Loading, Notice, StatusBadge } from '@/components/bits'
import { PageHeader } from '@/components/page-header'
import { ngoApi } from '../../lib/ngo-api'

// POST /admin/opportunities/resync copies every opportunity to the Volunteer service's
// matching index. Safe to run any time; it reports scanned / synced / failed.
function ResyncCard() {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  async function run() {
    setBusy(true)
    setError('')
    try {
      const data = await ngoApi('/admin/opportunities/resync', { method: 'POST' })
      setResult(data)
      toast.success('Resync finished', { description: `${data.synced} of ${data.scanned} opportunities synced.` })
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Matching index</CardTitle>
        <CardDescription>
          Recopies every opportunity to the Volunteer service so recommendations stay current. Safe to run any time.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-[15px]">
        <Button variant="outline" onClick={run} disabled={busy} className="w-fit">
          <RefreshCwIcon className={busy ? 'animate-spin' : undefined} aria-hidden />
          {busy ? 'Resyncing…' : 'Resync now'}
        </Button>
        {error && <Notice tone="error">{error}</Notice>}
        {result && (
          <dl className="grid grid-cols-3 gap-2 text-center">
            {['scanned', 'synced', 'failed'].map((k) => (
              <div key={k} className="rounded-[10px] bg-muted p-3">
                <dt className="text-xs capitalize text-muted-foreground">{k}</dt>
                <dd className="text-xl font-semibold tabular-nums">{result[k]}</dd>
              </div>
            ))}
          </dl>
        )}
        {result?.failedOpportunityIds?.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Failed: {result.failedOpportunityIds.join(', ')}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export default function AdminDashboard() {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('pending')

  useEffect(() => {
    let active = true
    ngoApi('/admin/ngos')
      .then((data) => {
        if (active) {
          setItems(data.items)
          setCursor(data.nextCursor)
        }
      })
      .catch((error) => { if (active) setError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  async function load(more = false) {
    setBusy(true)
    setError('')
    try {
      const query = more && cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
      const data = await ngoApi(`/admin/ngos${query}`)
      setItems((previous) => more ? [...previous, ...data.items] : data.items)
      setCursor(data.nextCursor)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function decide(ngoId, status) {
    setBusy(true)
    setError('')
    try {
      const data = await ngoApi(`/admin/ngos/${encodeURIComponent(ngoId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setItems((previous) => previous.map(
        (item) => item.ngoId === ngoId ? data.ngo : item
      ))
      toast.success(`${data.ngo.name} ${status}`)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const count = (status) => items.filter((item) => item.status === status).length
  const plus = (n) => (cursor ? `${n}+` : n)
  const shown = items.filter((item) => filter === 'all' || item.status === filter)

  return (
    <>
      <PageHeader
        title="NGO approvals"
        subtitle="Review organization registrations before they can publish opportunities."
        stats={[
          { label: 'Waiting', value: loading ? '–' : plus(count('pending')), note: 'Need a decision', icon: HourglassIcon },
          { label: 'Approved', value: loading ? '–' : plus(count('approved')), note: 'Can post', icon: BadgeCheckIcon },
          { label: 'Rejected', value: loading ? '–' : plus(count('rejected')), note: 'Blocked from posting', icon: BadgeXIcon },
          { label: 'Registrations', value: loading ? '–' : plus(items.length), note: 'Loaded so far', icon: Building2Icon },
        ]}
      />

      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-[15px] xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Registrations</CardTitle>
            <CardAction className="flex items-center gap-2">
              <Tabs value={filter} onValueChange={setFilter}>
                <TabsList>
                  <TabsTrigger value="pending">Pending</TabsTrigger>
                  <TabsTrigger value="all">All</TabsTrigger>
                </TabsList>
              </Tabs>
              <Button variant="outline" size="sm" onClick={() => load()} disabled={loading || busy}>
                <RefreshCwIcon aria-hidden className={busy ? 'animate-spin' : undefined} />
                Refresh
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-2">
            {loading ? <Loading>Loading…</Loading> : shown.length === 0 ? (
              <Empty title={filter === 'pending' ? 'Nothing waiting' : 'No registrations found'}>
                {cursor ? 'Choose Load more to check the next page.' : null}
              </Empty>
            ) : (
              shown.map((ngo) => (
                <article key={ngo.ngoId} className="grid gap-3 rounded-[10px] border p-[15px] md:grid-cols-[1fr_auto]">
                  <div className="grid gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="leading-tight font-medium tracking-[-0.005em]">{ngo.name}</p>
                      <StatusBadge status={ngo.status} />
                    </div>
                    <p className="text-sm leading-snug text-muted-foreground">
                      {ngo.location}
                      {ngo.contactEmail && <>, {ngo.contactEmail}</>}
                    </p>
                    <p className="mt-2 text-sm whitespace-pre-wrap">{ngo.description}</p>
                  </div>
                  {ngo.status === 'pending' && (
                    <div className="flex items-start gap-2 md:justify-end">
                      <Button disabled={busy} onClick={() => decide(ngo.ngoId, 'approved')}>
                        Approve
                      </Button>
                      <Button variant="outline" disabled={busy} onClick={() => decide(ngo.ngoId, 'rejected')}>
                        Reject
                      </Button>
                    </div>
                  )}
                </article>
              ))
            )}
            {cursor && (
              <div>
                <Button variant="outline" disabled={loading || busy} onClick={() => load(true)}>
                  Load more
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
        <div>
          <ResyncCard />
        </div>
      </div>
    </>
  )
}
