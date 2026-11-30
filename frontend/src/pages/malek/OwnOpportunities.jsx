import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CompassIcon, ArchiveIcon, PlusIcon, SirenIcon, UsersRoundIcon, RefreshCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Empty, Loading, Notice } from '@/components/bits'
import { OpportunityRow } from '@/components/opportunity-row'
import { PageHeader } from '@/components/page-header'
import PostOpportunity from './PostOpportunity'
import { ngoApi } from '../../lib/ngo-api'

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
          { label: 'Open opportunities', value: loading && !items.length ? '–' : plus(open.length), note: 'Taking applications', icon: CompassIcon },
          { label: 'Closed', value: loading && !items.length ? '–' : plus(items.length - open.length), note: 'No longer listed', icon: ArchiveIcon },
          { label: 'Urgent', value: loading && !items.length ? '–' : plus(open.filter(item => item.isCrisis).length), note: 'Open crisis responses', icon: SirenIcon },
          { label: 'Places offered', value: loading && !items.length ? '–' : plus(open.reduce((n, item) => n + Number(item.capacity || 0), 0)), note: 'Across open opportunities', icon: UsersRoundIcon },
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
        <div className="grid content-start gap-[15px]">{aside}</div>
      </div>
    </>
  )
}
