import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Empty, Loading, MatchScore, Notice } from '@/components/bits'
import { OpportunityRow } from '@/components/opportunity-row'
import { PageHeader } from '@/components/page-header'
import { volunteerApi } from '../../lib/volunteer-api'
import ApplyButton from '../ahmad/ApplyButton'

// GET /me/recommendations -> { items: [{opportunityId, title, location, startAt, score}],
//                              ranked: bool, reason: null | 'profile_missing' | 'matching_unavailable' }
// The backend takes the volunteer from the access token; this page never sends an id.

const LIMIT = 10

export function FallbackNotice({ reason }) {
  if (reason === 'profile_missing') {
    return (
      <Notice>
        Add your skills and availability on{' '}
        <Link to="/profile" className="font-medium underline underline-offset-4">My profile</Link>{' '}
        to get personal matches. Until then, here are the soonest open opportunities.
      </Notice>
    )
  }
  if (reason === 'matching_unavailable') {
    return (
      <Notice>
        Personal matching is unavailable right now, so these are the soonest open
        opportunities. Try refreshing in a minute.
      </Notice>
    )
  }
  return null
}

export default function Recommendations() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (isActive = () => true) => {
    setLoading(true)
    setError('')
    try {
      const result = await volunteerApi(`/me/recommendations?limit=${LIMIT}`)
      if (!Array.isArray(result.items)) {
        throw new Error('The volunteer service returned an unexpected response.')
      }
      if (isActive()) setData(result)
    } catch (err) {
      if (isActive()) setError(err.message)
    } finally {
      if (isActive()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])

  const items = data?.items ?? []

  return (
    <>
      <PageHeader
        title="Recommended for you"
        subtitle="Open opportunities ranked by how closely they match your skills, availability, location and bio."
        action={
          <Button variant="secondary" onClick={() => load()} disabled={loading}>
            <RefreshCwIcon aria-hidden className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      {error && <Notice tone="error">{error}</Notice>}
      {!loading && data && <FallbackNotice reason={data.reason} />}

      <Card>
        <CardContent className="-mx-2 grid gap-1">
          {loading && !data && <Loading>Finding your matches…</Loading>}

          {!loading && !error && data && items.length === 0 && (
            <Empty title="No open opportunities right now">Check back when an NGO posts a new opportunity.</Empty>
          )}

          {items.map((item, index) => (
            <div key={item.opportunityId}>
              {data.ranked && index === 0 && (
                <p className="px-[15px] pt-1 pb-3 text-xs leading-none font-medium tracking-[0.14em] text-primary uppercase">Best match</p>
              )}
              <OpportunityRow
                opportunity={item}
                aside={<MatchScore value={item.score} />}
                actions={<ApplyButton opportunity={item} />}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      {data?.ranked && (
        <p className="text-xs text-muted-foreground">
          Match is how closely your profile and the opportunity mean the same thing, as judged by the
          Amazon Titan AI model, weighted by how many of the required skills you have. Opportunities
          outside your chosen availability rank lower.
        </p>
      )}
    </>
  )
}
