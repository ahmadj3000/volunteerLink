import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { RefreshCwIcon } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Empty, Loading, MatchScore, Notice, StatusBadge } from '@/components/bits'
import { PageHeader } from '@/components/page-header'
import { initials } from '@/lib/format'
import { ngoApi } from '../../lib/ngo-api'

// Best AI match first (Ahmad's ranking, backend/volunteer/internal.py). Applicants without
// a score keep the server's newest-first order after them; Array.sort is stable.
function byMatch(items) {
  return [...items].sort((a, b) => {
    const sa = typeof a.score === 'number' ? a.score : -Infinity
    const sb = typeof b.score === 'number' ? b.score : -Infinity
    return sb - sa
  })
}

function mergeItems(previous, incoming, key) {
  return [...new Map(
    [...previous, ...incoming].map((item) => [item[key], item]),
  ).values()]
}

function ApplicantList({ opportunityId }) {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [capacity, setCapacity] = useState(0)
  const [acceptedCount, setAcceptedCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [deciding, setDeciding] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const busy = useRef(false)
  const version = useRef(0)

  useEffect(() => {
    let active = true
    busy.current = true

    ngoApi(
      `/ngo/opportunities/${encodeURIComponent(opportunityId)}/applicants`,
    )
      .then((data) => {
        if (!active) return
        setItems(byMatch(data.items))
        setCursor(data.nextCursor ?? null)
        setCapacity(data.capacity)
        setAcceptedCount(data.acceptedCount)
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
      .finally(() => {
        if (active) {
          busy.current = false
          setLoading(false)
        }
      })

    return () => {
      active = false
      version.current += 1
    }
  }, [opportunityId])

  async function load(more = false) {
    if (busy.current) return
    busy.current = true
    const current = ++version.current
    setLoading(true)
    setError('')
    setNotice('')

    try {
      const query = more && cursor
        ? `?cursor=${encodeURIComponent(cursor)}`
        : ''
      const data = await ngoApi(
        `/ngo/opportunities/${encodeURIComponent(opportunityId)}/applicants${query}`,
      )

      if (current !== version.current) return

      setItems((previous) => byMatch(more
        ? mergeItems(previous, data.items, 'applicationId')
        : data.items))
      setCursor(data.nextCursor ?? null)
      setCapacity(data.capacity)
      setAcceptedCount(data.acceptedCount)
    } catch (error) {
      if (current === version.current) setError(error.message)
    } finally {
      if (current === version.current) {
        busy.current = false
        setLoading(false)
      }
    }
  }

  async function decide(applicationId, decision) {
    if (busy.current) return
    busy.current = true
    const current = ++version.current
    setDeciding(applicationId)
    setError('')
    setNotice('')

    try {
      const data = await ngoApi(
        `/ngo/applications/${encodeURIComponent(applicationId)}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        },
      )

      if (current !== version.current) return

      setItems((previous) => previous.map((item) =>
        item.applicationId === applicationId
          ? { ...item, ...data.application }
          : item))

      if (decision === 'accepted') {
        setAcceptedCount((previous) => previous + 1)
      }

      setNotice(
        decision === 'accepted'
          ? 'Applicant accepted.'
          : 'Applicant rejected.',
      )
    } catch (error) {
      if (current === version.current) {
        setError(`${error.message} Refresh applicants before trying again.`)
      }
    } finally {
      if (current === version.current) {
        busy.current = false
        setDeciding('')
      }
    }
  }

  const locked = loading || Boolean(deciding)
  const full = acceptedCount >= capacity

  return (
    <div className="grid gap-[15px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!loading ? (
          <span className={full ? 'text-sm font-medium text-destructive' : 'text-sm text-muted-foreground'}>
            Accepted: {acceptedCount} / {capacity}{full ? ', all places are filled' : ''}
          </span>
        ) : <span />}
        <Button variant="outline" size="sm" onClick={() => load()} disabled={locked}>
          <RefreshCwIcon aria-hidden className={loading ? 'animate-spin' : undefined} />
          Refresh applicants
        </Button>
      </div>

      {!loading && items.some((item) => typeof item.score === 'number') && (
        <p className="text-sm text-muted-foreground">
          Sorted by AI match score. Applicants without a profile appear last.
        </p>
      )}

      {loading && <Loading>Loading applicants…</Loading>}
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {!loading && !error && items.length === 0 && (
        <Empty title={cursor ? 'No applicants on this page' : 'No applications yet for this opportunity'}>
          {cursor ? 'Choose Load more.' : null}
        </Empty>
      )}

      {items.map((item) => (
        <article
          key={item.applicationId}
          className="grid gap-3 rounded-[10px] border p-[15px] md:grid-cols-[1fr_auto]"
        >
          <div className="flex gap-3">
            <Avatar className="size-10">
              <AvatarFallback className="bg-secondary text-secondary-foreground">
                {initials(item.fullName || 'Volunteer')}
              </AvatarFallback>
            </Avatar>
            <div className="grid gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="leading-tight font-medium tracking-[-0.005em]">{item.fullName || 'Volunteer'}</p>
                <MatchScore value={item.score} />
                <StatusBadge status={item.status} />
              </div>
              <p className="text-sm leading-snug text-muted-foreground">
                {item.location || 'Location not provided'}
                {', available '}
                {item.availability?.length ? item.availability.join(', ') : 'not provided'}
              </p>
              <p className="mt-2 text-sm">
                Skills: {item.skills?.length ? item.skills.join(', ') : 'Not provided'}
              </p>
              {item.message && (
                <p className="mt-1 text-sm whitespace-pre-wrap text-muted-foreground">{item.message}</p>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                Applied {new Date(item.appliedAt).toLocaleString()}
              </p>
            </div>
          </div>

          {item.status === 'pending' && (
            <div className="flex items-start gap-2 md:justify-end">
              <Button
                disabled={locked || full}
                title={full ? 'All places are filled' : undefined}
                onClick={() => decide(item.applicationId, 'accepted')}
              >
                {deciding === item.applicationId ? 'Saving…' : 'Accept'}
              </Button>
              <Button
                variant="outline"
                disabled={locked}
                onClick={() => decide(item.applicationId, 'rejected')}
              >
                Reject
              </Button>
            </div>
          )}
        </article>
      ))}

      {cursor && (
        <div>
          <Button variant="outline" onClick={() => load(true)} disabled={locked}>
            Load more applicants
          </Button>
        </div>
      )}
    </div>
  )
}

export default function Applicants() {
  const [opportunities, setOpportunities] = useState([])
  const [cursor, setCursor] = useState(null)
  // The NGO dashboard's Review button passes the opportunity to open.
  const { state: navState } = useLocation()
  const [selected, setSelected] = useState(navState?.opportunityId ?? '')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const busy = useRef(false)

  useEffect(() => {
    let active = true
    busy.current = true

    ngoApi('/ngo/opportunities')
      .then((data) => {
        if (!active) return
        setOpportunities(data.items)
        setCursor(data.nextCursor ?? null)
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
      .finally(() => {
        if (active) {
          busy.current = false
          setLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [])

  async function loadMore() {
    if (busy.current || !cursor) return
    busy.current = true
    setLoading(true)
    setError('')

    try {
      const data = await ngoApi(
        `/ngo/opportunities?cursor=${encodeURIComponent(cursor)}`,
      )
      setOpportunities((previous) =>
        mergeItems(previous, data.items, 'opportunityId'))
      setCursor(data.nextCursor ?? null)
    } catch (error) {
      setError(error.message)
    } finally {
      busy.current = false
      setLoading(false)
    }
  }

  const selectedItem = opportunities.find((item) => item.opportunityId === selected)

  return (
    <>
      <PageHeader
        title="Review applicants"
        subtitle="Select one of your opportunities to review its applications."
      />

      {error && <Notice tone="error">{error}</Notice>}

      <Card>
        <CardHeader className="gap-3">
          <div className="grid gap-2 sm:max-w-md">
            <Label htmlFor="pick-opportunity">Opportunity</Label>
            <Select
              value={selected || null}
              onValueChange={(value) => setSelected(value ?? '')}
              disabled={loading && opportunities.length === 0}
            >
              <SelectTrigger id="pick-opportunity" className="w-full">
                <SelectValue placeholder="Choose an opportunity">
                  {() => (selectedItem ? `${selectedItem.title} (${selectedItem.status})` : 'Choose an opportunity')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {opportunities.map((item) => (
                  <SelectItem key={item.opportunityId} value={item.opportunityId}>
                    {item.title} ({item.status})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {cursor && (
            <CardAction className="self-end">
              <Button variant="outline" size="sm" onClick={loadMore} disabled={loading}>
                Load more opportunities
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="grid gap-[15px]">
          {loading && opportunities.length === 0 && <Loading rows={1}>Loading opportunities…</Loading>}

          {!loading && !error && opportunities.length === 0 && (
            <Empty title={cursor ? 'No opportunities on this page' : 'Your organization has no opportunities yet'}>
              {cursor ? 'Choose Load more.' : null}
            </Empty>
          )}

          {selected ? (
            <>
              {selectedItem && <CardTitle className="text-lg">{selectedItem.title}</CardTitle>}
              <ApplicantList key={selected} opportunityId={selected} />
            </>
          ) : opportunities.length > 0 ? (
            <Empty title="Choose an opportunity above to see its applicants" />
          ) : null}
        </CardContent>
      </Card>
    </>
  )
}
