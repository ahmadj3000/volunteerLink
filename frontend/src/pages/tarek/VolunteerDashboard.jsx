import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookmarkCheckIcon, CalendarCheck2Icon, CompassIcon, SparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, Loading, MatchScore, Notice } from '@/components/bits'
import { OpportunityRow } from '@/components/opportunity-row'
import { PageHeader } from '@/components/page-header'
import { formatDate } from '@/lib/format'
import { ngoApi } from '../../lib/ngo-api'
import { volunteerApi } from '../../lib/volunteer-api'
import ApplyButton from '../ahmad/ApplyButton'
import { FallbackNotice } from './Recommendations'

// Volunteer home. Reads the same three endpoints the other pages use (first page of each),
// so every number here is real. A "+" means more pages exist.

function ViewAll({ to }) {
  return (
    <Button variant="link" size="sm" className="h-auto px-0" nativeButton={false} render={<Link to={to} />}>
      View all
    </Button>
  )
}

function settle(result) {
  return result.status === 'fulfilled'
    ? { data: result.value, error: '' }
    : { data: null, error: result.reason?.message || 'Could not load this section.' }
}

export default function VolunteerDashboard() {
  const [state, setState] = useState(null)

  useEffect(() => {
    let active = true
    Promise.allSettled([
      ngoApi('/opportunities'),
      volunteerApi('/me/applications'),
      volunteerApi('/me/recommendations?limit=4'),
    ]).then(([opps, apps, recs]) => {
      if (active) setState({ opps: settle(opps), apps: settle(apps), recs: settle(recs) })
    })
    return () => {
      active = false
    }
  }, [])

  if (!state) {
    return (
      <>
        <PageHeader title="Dashboard" subtitle="Here is what is open for you." />
        <Loading variant="dashboard">Loading your dashboard…</Loading>
      </>
    )
  }

  const opps = Array.isArray(state.opps.data?.items) ? state.opps.data.items : []
  const oppsMore = Boolean(state.opps.data?.nextCursor)
  const apps = Array.isArray(state.apps.data?.items) ? state.apps.data.items : []
  const appsMore = Boolean(state.apps.data?.nextCursor)
  const recs = state.recs.data
  const recItems = Array.isArray(recs?.items) ? recs.items : []
  // A 0% top score means nothing fits yet, so it isn't shown as a "best match".
  const best = recs?.ranked && recItems[0]?.score > 0 ? recItems[0] : undefined
  const plus = (n, more) => (more ? `${n}+` : n)
  const soonest = [...opps].sort((a, b) => String(a.startAt).localeCompare(String(b.startAt))).slice(0, 4)

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Here is what is open for you."
        stats={[
          {
            label: 'Open opportunities',
            value: state.opps.error ? '–' : plus(opps.length, oppsMore),
            note: state.opps.error ? 'Could not load' : `${opps.filter((o) => o.isCrisis).length} urgent crisis response`,
            icon: CompassIcon,
          },
          {
            label: 'My applications',
            value: state.apps.error ? '–' : plus(apps.length, appsMore),
            note: state.apps.error
              ? 'Could not load'
              : `${apps.filter((a) => a.status === 'pending').length} waiting for a decision`,
            icon: BookmarkCheckIcon,
          },
          {
            label: 'Accepted',
            value: state.apps.error ? '–' : apps.filter((a) => a.status === 'accepted').length,
            note: 'Confirmed places',
            icon: CalendarCheck2Icon,
          },
          {
            label: 'Best match',
            value: best ? `${Math.round(best.score * 100)}%` : 'None',
            note: best ? best.title : 'Add skills to your profile to get matches',
            icon: SparklesIcon,
          },
        ]}
      />

      <div className="grid gap-[15px] xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Open opportunities</CardTitle>
            <CardAction>
              <ViewAll to="/explore" />
            </CardAction>
          </CardHeader>
          <CardContent className="-mx-2 grid gap-1">
            {state.opps.error ? (
              <Notice tone="error">{state.opps.error}</Notice>
            ) : soonest.length === 0 ? (
              <Empty title="No open opportunities right now">Check back when an NGO posts one.</Empty>
            ) : (
              soonest.map((o) => (
                <OpportunityRow
                  key={o.opportunityId}
                  opportunity={o}
                  showDescription={false}
                  actions={<ApplyButton opportunity={o} />}
                />
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Recommended for you</CardTitle>
            <CardAction>
              <ViewAll to="/recommendations" />
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-2">
            {state.recs.error && <Notice tone="error">{state.recs.error}</Notice>}
            {recs && <FallbackNotice reason={recs.reason} />}
            {!state.recs.error && recItems.length === 0 && <Empty title="No recommendations yet" />}
            {recItems.map((r) => (
              <div key={r.opportunityId} className="grid gap-3 rounded-[10px] border bg-background/50 p-[15px]">
                <div className="grid gap-0.5">
                  <Link
                    to={`/opportunities/${encodeURIComponent(r.opportunityId)}`}
                    state={{ opportunity: r }}
                    className="leading-tight font-medium tracking-[-0.005em] underline-offset-4 hover:text-primary hover:underline"
                  >
                    {r.title}
                  </Link>
                  <p className="text-sm leading-snug text-muted-foreground">
                    {r.location}, {formatDate(r.startAt)}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <MatchScore value={r.score} />
                  <ApplyButton opportunity={r} size="sm" />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
