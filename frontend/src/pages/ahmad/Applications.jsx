import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Empty, Loading, Notice, StatusBadge } from '@/components/bits'
import { PageHeader } from '@/components/page-header'
import { volunteerApi } from '../../lib/volunteer-api'

const FILTERS = ['all', 'pending', 'accepted', 'rejected', 'expired']

function displayDate(value) {
  return value ? new Date(value).toLocaleString() : 'Not available'
}

export default function Applications() {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const requestVersion = useRef(0)
  const busy = useRef(false)

  useEffect(() => {
    const version = ++requestVersion.current
    busy.current = true

    volunteerApi('/me/applications')
      .then((data) => {
        if (version !== requestVersion.current) return
        if (!Array.isArray(data.items)) {
          throw new Error('Could not read your applications.')
        }
        setItems(data.items)
        setCursor(data.nextCursor ?? null)
      })
      .catch((error) => {
        if (version === requestVersion.current) {
          setError(error.message)
        }
      })
      .finally(() => {
        if (version === requestVersion.current) {
          busy.current = false
          setLoading(false)
        }
      })

    return () => {
      requestVersion.current += 1
      busy.current = false
    }
  }, [])

  async function load(more = false) {
    if (busy.current) return
    busy.current = true

    const version = ++requestVersion.current
    setLoading(true)
    setError('')

    try {
      const path = more && cursor
        ? `/me/applications?cursor=${encodeURIComponent(cursor)}`
        : '/me/applications'

      const data = await volunteerApi(path)
      if (version !== requestVersion.current) return

      if (!Array.isArray(data.items)) {
        throw new Error('Could not read your applications.')
      }

      setItems((previous) => {
        const combined = more ? [...previous, ...data.items] : data.items
        return [...new Map(
          combined.map((item) => [item.applicationId, item]),
        ).values()]
      })
      setCursor(data.nextCursor ?? null)
    } catch (error) {
      if (version === requestVersion.current) {
        setError(error.message)
      }
    } finally {
      if (version === requestVersion.current) {
        busy.current = false
        setLoading(false)
      }
    }
  }

  const shown = items.filter((item) => filter === 'all' || item.status === filter)
  const count = (status) => items.filter((item) => status === 'all' || item.status === status).length

  return (
    <>
      <PageHeader
        title="My applications"
        subtitle="Follow the progress of your volunteering applications."
        action={
          <Button variant="secondary" onClick={() => load()} disabled={loading}>
            <RefreshCwIcon aria-hidden className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      {error && <Notice tone="error">{error}</Notice>}

      <Card>
        <CardHeader>
          <Tabs value={filter} onValueChange={setFilter}>
            <TabsList className="flex-wrap">
              {FILTERS.map((status) => (
                <TabsTrigger key={status} value={status} className="capitalize">
                  {status}
                  <span className="tabular-nums text-muted-foreground">{count(status)}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent className="grid gap-2">
          {loading && items.length === 0 && <Loading>Loading applications…</Loading>}

          {!loading && !error && items.length === 0 && (
            <Empty title="No applications on this page">
              {cursor ? (
                'Choose Load more to check the next page.'
              ) : (
                <>
                  <Link to="/explore" className="font-medium text-primary underline-offset-4 hover:underline">
                    Explore opportunities
                  </Link>{' '}
                  and apply to one that interests you.
                </>
              )}
            </Empty>
          )}

          {items.length > 0 && shown.length === 0 && <Empty title={`No ${filter} applications on this page`} />}

          {shown.map((item) => (
            <article
              key={item.applicationId}
              className="grid gap-3 rounded-[10px] border p-[15px] md:grid-cols-[1fr_auto]"
            >
              <div className="grid gap-0.5">
                <Link
                  to={`/opportunities/${encodeURIComponent(item.opportunityId)}`}
                  className="w-fit leading-tight font-medium tracking-[-0.005em] underline-offset-4 hover:text-primary hover:underline"
                >
                  {item.opportunityTitle}
                </Link>
                <p className="text-sm leading-snug text-muted-foreground">
                  Starts {displayDate(item.opportunityStartAt)}
                </p>
                {item.message && (
                  <p className="mt-2 text-sm whitespace-pre-wrap">Your message: {item.message}</p>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  Applied {displayDate(item.appliedAt)}
                  {item.decidedAt && `, decision recorded ${displayDate(item.decidedAt)}`}
                </p>
              </div>
              <div>
                <StatusBadge status={item.status} />
              </div>
            </article>
          ))}

          {cursor && (
            <div>
              <Button variant="outline" onClick={() => load(true)} disabled={loading}>
                {loading ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  )
}
