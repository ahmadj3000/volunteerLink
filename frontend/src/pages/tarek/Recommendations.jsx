import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { volunteerApi } from '../../lib/volunteer-api'
import ApplyButton from '../ahmad/ApplyButton'
import { formatDate } from '../../lib/format'
import { EmptyState, Icon, MatchBadge, MatchBar, Meta, PageHeader } from '../../ui'

// GET /me/recommendations -> { items: [{opportunityId, title, location, startAt, score}],
//                              ranked: bool, reason: null | 'profile_missing' | 'matching_unavailable' }
// The backend takes the volunteer from the access token; this page never sends an id.

const LIMIT = 10

function FallbackNotice({ reason }) {
  if (reason === 'profile_missing') {
    return (
      <p className="notice">
        Add your skills and availability on <Link to="/profile">My profile</Link> to get
        personal matches. Until then, here are the soonest open opportunities.
      </p>
    )
  }
  if (reason === 'matching_unavailable') {
    return (
      <p className="notice">
        Personal matching is unavailable right now, so these are the soonest open
        opportunities. Try refreshing in a minute.
      </p>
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

  const best = data?.ranked ? items[0] : null

  return (
    <>
      <PageHeader
        eyebrow="Make your skills count"
        title="Recommended for you"
        subtitle="Open opportunities ranked by how closely they match your skills, availability, location and bio."
        actions={(
          <button type="button" className="on-dark" onClick={() => load()} disabled={loading}>
            <Icon name="refresh" size={15} /> Refresh
          </button>
        )}
      >
        {!loading && best && (
          <div className="stat-card">
            <div className="stat-label"><span className="stat-icon"><Icon name="sparkles" size={15} /></span>Your best match</div>
            <div className="stat-value" style={{ fontSize: 20 }}>{best.title}</div>
            <div className="stat-note">{best.score?.toFixed(2)} match · {best.location}</div>
          </div>
        )}
      </PageHeader>

      {error && <p role="alert">{error}</p>}
      {loading && <p className="muted">Finding your matches…</p>}
      {!loading && data && <FallbackNotice reason={data.reason} />}

      {!loading && !error && data && items.length === 0 && (
        <EmptyState icon="sparkles" title="No open opportunities right now">
          Check back when an NGO posts a new opportunity.
        </EmptyState>
      )}

      <div className="card-grid">
        {items.map((item, index) => (
          <article
            key={item.opportunityId}
            className={`opp-card ${data.ranked && index === 0 ? 'best' : ''}`}
          >
            {data.ranked && index === 0 && <span className="ribbon">Best match</span>}
            <h3><Link className="title-link" to={`/opportunities/${encodeURIComponent(item.opportunityId)}`} state={{ opportunity: item }}>{item.title}</Link></h3>
            {typeof item.score === 'number' && (
              <div className="row">
                <MatchBadge score={item.score} big />
                <MatchBar score={item.score} />
              </div>
            )}
            <div className="metas">
              <Meta icon="pin">{item.location}</Meta>
              <Meta icon="calendar">{formatDate(item.startAt)}</Meta>
            </div>
            <div className="opp-card-foot">
              <span className="small-text">#{index + 1} for you</span>
              <ApplyButton opportunity={item} />
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
