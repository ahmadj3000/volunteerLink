import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ClipboardListIcon, CompassIcon, HourglassIcon, PlusIcon, UsersRoundIcon, RefreshCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Empty, Loading, MatchScore, Meta, Notice } from '@/components/bits'
import { OpportunityRow } from '@/components/opportunity-row'
import { PageHeader } from '@/components/page-header'
import PostOpportunity from './PostOpportunity'
import { ngoApi } from '../../lib/ngo-api'
import { initials } from '@/lib/format'

// First page of applicants for each listed opportunity, already ranked by the
// Volunteer backend. Ported from Ahmad's dashboard (malek-ahmad-FINAL-integration-copy).
// One failed call only hides that opportunity's numbers.
async function loadApplicants(ids) {
  const results = await Promise.allSettled(ids.map(id =>
    ngoApi(`/ngo/opportunities/${encodeURIComponent(id)}/applicants`)))
  const byId = {}
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') byId[ids[index]] = result.value
  })
  return byId
}

function CloseButton({ item, disabled, onConfirm }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" disabled={disabled} />}>Close</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Close this opportunity?</DialogTitle>
          <DialogDescription>
            “{item.title}” will no longer appear in Explore opportunities.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Keep open</DialogClose>
          <DialogClose render={<Button variant="destructive" />} onClick={onConfirm}>
            Close opportunity
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The approved NGO's workspace: header with stats, the opportunity list, and `aside` on the right. */
export default function OwnOpportunities({ ngoName, aside }) {
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [applicants, setApplicants] = useState({})
  const [applicantsLoading, setApplicantsLoading] = useState(true)

  // Reload applicant numbers whenever the set of listed opportunities changes.
  const idsKey = items.map(item => item.opportunityId).sort().join(',')
  useEffect(() => {
    let active = true
    setApplicantsLoading(true)
    loadApplicants(idsKey ? idsKey.split(',') : [])
      .then(byId => { if (active) setApplicants(byId) })
      .finally(() => { if (active) setApplicantsLoading(false) })
    return () => { active = false }
  }, [idsKey])

  useEffect(() => {
    let active = true
    ngoApi('/ngo/opportunities')
      .then(data => {
        if (!active) return
        setItems(data.items)
        setCursor(data.nextCursor)
      })
      .catch(error => {
        if (active) setError(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  async function load(more = false) {
    setLoading(true)
    setError('')
    try {
      const path = more && cursor
        ? `/ngo/opportunities?cursor=${encodeURIComponent(cursor)}`
        : '/ngo/opportunities'
      const data = await ngoApi(path)
      setItems(previous => {
        const combined = more ? [...previous, ...data.items] : data.items
        return [...new Map(
          combined.map(item => [item.opportunityId, item])
        ).values()]
      })
      setCursor(data.nextCursor)
    } catch (error) {
      setError(error.message)
    } finally {
      setLoading(false)
    }
  }

  async function close(item) {
    setBusy(true)
    setError('')
    try {
      await ngoApi(
        `/ngo/opportunities/${encodeURIComponent(item.opportunityId)}/close`,
        {
          method: 'PATCH',
          body: JSON.stringify({ expectedUpdatedAt: item.updatedAt }),
        }
      )
      setItems(previous => previous.map(post =>
        post.opportunityId === item.opportunityId
          ? { ...post, status: 'closed' }
          : post
      ))
      toast.success(`Closed: ${item.title}`)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const open = items.filter(item => item.status === 'open')
  const plus = (n) => (cursor ? `${n}+` : n)
  const allApplications = Object.values(applicants).flatMap(data => data.items || [])
  const pending = allApplications.filter(item => item.status === 'pending')
  const titleOf = Object.fromEntries(items.map(item => [item.opportunityId, item.title]))
  const accepted = open.reduce((n, item) => n + (applicants[item.opportunityId]?.acceptedCount ?? 0), 0)
  const offered = open.reduce((n, item) => n + Number(item.capacity || 0), 0)
  const bestMatched = pending
    .filter(item => typeof item.score === 'number')
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
  const listLoading = loading && !items.length
  const countsLoading = listLoading || applicantsLoading
  const sorted = [...items].sort((a, b) =>
    a.status === b.status
      ? String(a.startAt).localeCompare(String(b.startAt))
      : a.status === 'open' ? -1 : 1)

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`Welcome back, ${ngoName}. Here is what you have posted.`}
        action={
          <PostOpportunity
            onSaved={created => setItems(previous => [created, ...previous])}
            trigger={
              <Button size="lg" className="bg-card text-foreground hover:bg-card/90">
                <PlusIcon aria-hidden />
                Post opportunity
              </Button>
            }
          />
        }
        stats={[
          { label: 'Open opportunities', value: listLoading ? '–' : plus(open.length), note: `${plus(items.length - open.length)} closed`, icon: CompassIcon },
          { label: 'Applications', value: countsLoading ? '–' : allApplications.length, note: `${pending.length} pending`, icon: ClipboardListIcon },
          { label: 'Pending review', value: countsLoading ? '–' : pending.length, note: 'Expire after 48 h with no answer', icon: HourglassIcon },
          { label: 'Places filled', value: countsLoading ? '–' : `${accepted}/${offered}`, note: 'Across open opportunities', icon: UsersRoundIcon },
        ]}
      />

      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-[15px] xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Your opportunities</CardTitle>
            <CardAction>
              <Button variant="outline" size="sm" onClick={() => load()} disabled={loading || busy}>
                <RefreshCwIcon aria-hidden className={loading ? 'animate-spin' : undefined} />
                Refresh
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="-mx-2 grid gap-1">
            {loading && !items.length && <Loading>Loading your posts…</Loading>}
            {!loading && !error && items.length === 0 && (
              <Empty title={cursor ? 'No posts in this page' : 'You have no posted opportunities yet'}>
                {cursor ? 'Choose Load more.' : 'Use Post opportunity to add your first one.'}
              </Empty>
            )}
            {sorted.map(item => (
              <OpportunityRow
                key={item.opportunityId}
                opportunity={item}
                showStatus
                showDescription={false}
                aside={applicants[item.opportunityId] && (
                  <Meta icon={<ClipboardListIcon aria-hidden />}>
                    {applicants[item.opportunityId].items.length}
                    {applicants[item.opportunityId].nextCursor ? '+' : ''}
                    {applicants[item.opportunityId].items.length === 1 ? ' applicant' : ' applicants'}
                  </Meta>
                )}
                actions={item.status === 'open' ? (
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => navigate('/applicants', { state: { opportunityId: item.opportunityId } })}
                    >
                      Review
                    </Button>
                    <PostOpportunity
                      key={`${item.opportunityId}-${item.updatedAt}`}
                      opportunity={item}
                      onSaved={updated => setItems(previous => previous.map(post =>
                        post.opportunityId === updated.opportunityId ? updated : post
                      ))}
                      trigger={<Button variant="outline" disabled={busy || loading}>Edit</Button>}
                    />
                    <CloseButton item={item} disabled={busy || loading} onConfirm={() => close(item)} />
                  </>
                ) : undefined}
              />
            ))}
            {cursor && (
              <div className="px-2 pt-2">
                <Button variant="outline" onClick={() => load(true)} disabled={loading || busy}>
                  {loading ? 'Loading…' : 'Load more'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
        <div className="grid content-start gap-[15px]">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Best-matched applicants</CardTitle>
              <CardDescription>Pending applicants, ranked by AI match score.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2">
              {countsLoading ? (
                <Loading rows={1}>Loading applicants…</Loading>
              ) : bestMatched.length === 0 ? (
                <Empty title="No ranked pending applicants" />
              ) : (
                bestMatched.map(item => (
                  <div key={item.applicationId} className="flex items-center gap-3 rounded-[10px] border p-[15px]">
                    <Avatar>
                      <AvatarFallback className="bg-secondary text-secondary-foreground">
                        {initials(item.fullName || 'Volunteer')}
                      </AvatarFallback>
                    </Avatar>
                    <div className="grid min-w-0 flex-1 gap-1">
                      <p className="truncate leading-tight font-medium tracking-[-0.005em]">{item.fullName || 'Volunteer'}</p>
                      <p className="truncate text-sm text-muted-foreground">{titleOf[item.opportunityId]}</p>
                      <MatchScore value={item.score} className="justify-self-start" />
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => navigate('/applicants', { state: { opportunityId: item.opportunityId } })}
                    >
                      Review
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
          {aside}
        </div>
      </div>
    </>
  )
}
