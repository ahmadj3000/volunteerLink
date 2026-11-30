import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ngoApi } from '../../lib/ngo-api'
import { formatDate } from '../../lib/format'
import {
  Avatar, EmptyState, Icon, MatchBadge, MatchBar, Meta, PageHeader,
  StatusPill, Tag,
} from '../../ui'

function mergeItems(previous, incoming, key) {
  return [...new Map(
    [...previous, ...incoming].map((item) => [item[key], item]),
  ).values()]
}

// Best AI match first; applicants without a score keep the server's order
// (newest first) after them. Array.sort is stable, so ties keep their order.
function byMatch(items) {
  return [...items].sort((a, b) => {
    const sa = typeof a.score === 'number' ? a.score : -Infinity
    const sb = typeof b.score === 'number' ? b.score : -Infinity
    return sb - sa
  })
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
  const pct = capacity ? Math.min(100, Math.round((acceptedCount / capacity) * 100)) : 0
  const pendingCount = items.filter((item) => item.status === 'pending').length

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Applicants</h2>
          <p>Sorted by AI match score (Titan embeddings of the profile vs. the opportunity). Applicants without a profile appear last.</p>
        </div>
        <button type="button" className="ghost small" onClick={() => load()} disabled={locked}>
          <Icon name="refresh" size={14} /> Refresh
        </button>
      </div>

      {!loading && (
        <div className="capacity" style={{ marginBottom: 16 }}>
          <span className="capacity-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
          <span className={full ? 'full' : ''}>
            {acceptedCount} / {capacity} places filled{full ? ' — full' : ''}
          </span>
          <span>· {pendingCount} pending on this page</span>
        </div>
      )}

      {loading && <p className="muted">Loading applicants…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {!loading && !error && items.length === 0 && (
        <EmptyState icon="users" title={cursor ? 'No applicants on this page' : 'No applications yet'}>
          {cursor ? 'Choose “Load more applicants”.' : 'Applicants appear here as volunteers apply.'}
        </EmptyState>
      )}

      <div className="stack">
        {items.map((item, index) => (
          <article
            key={item.applicationId}
            className={`applicant ${index === 0 && typeof item.score === 'number' ? 'top' : ''}`}
          >
            <Avatar name={item.fullName} />
            <div className="body">
              <h3>
                {item.fullName || 'Volunteer'}
                <MatchBadge score={item.score} />
                <MatchBar score={item.score} />
              </h3>
              <div className="metas">
                <Meta icon="pin">{item.location || 'Location not provided'}</Meta>
                <Meta icon="calendar">
                  {item.availability?.length ? item.availability.join(', ') : 'Availability not provided'}
                </Meta>
                <Meta icon="file">Applied {formatDate(item.appliedAt)}</Meta>
              </div>
              {item.skills?.length > 0 && (
                <div className="tags">
                  {item.skills.map((skill) => <Tag key={skill}>{skill}</Tag>)}
                </div>
              )}
              {item.message && <p className="message">{item.message}</p>}
            </div>
            <div className="actions">
              <StatusPill status={item.status} />
              {item.status === 'pending' && (
                <>
                  <button
                    type="button"
                    className="small"
                    disabled={locked || full}
                    onClick={() => decide(item.applicationId, 'accepted')}
                  >
                    <Icon name="check" size={14} />
                    {deciding === item.applicationId ? 'Saving…' : 'Accept'}
                  </button>
                  <button
                    type="button"
                    className="danger small"
                    disabled={locked}
                    onClick={() => decide(item.applicationId, 'rejected')}
                  >
                    <Icon name="x" size={14} /> Reject
                  </button>
                  {full && <span className="small-text">All places are filled.</span>}
                </>
              )}
            </div>
          </article>
        ))}
      </div>

      {cursor && (
        <div className="load-more">
          <button type="button" className="secondary" onClick={() => load(true)} disabled={locked}>
            Load more applicants
          </button>
        </div>
      )}
    </section>
  )
}

export default function Applicants() {
  const [opportunities, setOpportunities] = useState([])
  const [cursor, setCursor] = useState(null)
  const [params, setParams] = useSearchParams()
  const selected = params.get('opp') || ''
  const setSelected = (value) => setParams(value ? { opp: value } : {}, { replace: true })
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

  const current = opportunities.find((item) => item.opportunityId === selected)

  return (
    <>
      <PageHeader
        eyebrow="NGO workspace"
        title="Review applicants"
        subtitle={current
          ? `${current.title} · ${formatDate(current.startAt)}`
          : 'Pick an opportunity to review its applicants, best match first.'}
      />

      {error && <p role="alert">{error}</p>}

      <section className="card">
        <div className="card-head">
          <h2>Your opportunities</h2>
          {loading && <span className="small-text">Loading…</span>}
        </div>
        {!loading && !error && opportunities.length === 0 && (
          <EmptyState icon="briefcase" title={cursor ? 'Nothing on this page' : 'No opportunities yet'}>
            {cursor ? 'Choose “Load more”.' : 'Post one from the NGO dashboard first.'}
          </EmptyState>
        )}
        <div className="opp-picker" role="group" aria-label="Opportunity">
          {opportunities.map((item) => (
            <button
              key={item.opportunityId}
              type="button"
              aria-pressed={item.opportunityId === selected}
              onClick={() => setSelected(item.opportunityId)}
            >
              {item.title}
              {item.status !== 'open' && <span className="small-text">({item.status})</span>}
            </button>
          ))}
          {cursor && (
            <button type="button" className="ghost" onClick={loadMore} disabled={loading}>
              Load more…
            </button>
          )}
        </div>
      </section>

      {selected && (
        <ApplicantList key={selected} opportunityId={selected} />
      )}
    </>
  )
}
