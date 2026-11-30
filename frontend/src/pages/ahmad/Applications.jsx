import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { volunteerApi } from '../../lib/volunteer-api'
import { formatDate } from '../../lib/format'
import { EmptyState, Icon, Meta, PageHeader, StatCard, StatusPill } from '../../ui'

const STATUS_NOTES = {
  pending: 'Waiting for the NGO. You’ll get an email when they decide.',
  accepted: 'You’re in! We’ll email you a reminder the day before.',
  rejected: 'Not this time. Other opportunities need you too.',
  expired: 'The NGO didn’t answer in time, so this application expired.',
}

export default function Applications() {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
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

  const count = (status) => items.filter((item) => item.status === status).length

  return (
    <>
      <PageHeader
        eyebrow="Your volunteering journey"
        title="My applications"
        subtitle="Follow each application from submitted to decided."
        actions={(
          <button type="button" className="on-dark" onClick={() => load()} disabled={loading}>
            <Icon name="refresh" size={15} /> Refresh
          </button>
        )}
      >
        <StatCard icon="file" label="Applications" value={loading ? '—' : `${items.length}${cursor ? '+' : ''}`} />
        <StatCard icon="hourglass" label="Pending" tone={count('pending') ? 'amber' : undefined}
          value={loading ? '—' : count('pending')} note="NGO has 48 h to answer" />
        <StatCard icon="check" label="Accepted" value={loading ? '—' : count('accepted')} />
      </PageHeader>

      {loading && <p className="muted">Loading applications…</p>}
      {error && <p role="alert">{error}</p>}

      <section className="card">
        {!loading && !error && items.length === 0 && (
          <EmptyState icon="file" title={cursor ? 'No applications on this page' : 'No applications yet'}>
            {cursor
              ? 'Choose Load more to check the next page.'
              : <>Find something on <Link to="/recommendations">Recommended for you</Link> and apply.</>}
          </EmptyState>
        )}

        <div className="list">
          {items.map((item) => (
            <div className="list-row" key={item.applicationId}>
              <div className="list-row-main">
                <div className="list-row-title">
                  <Link className="title-link" to={`/opportunities/${encodeURIComponent(item.opportunityId)}`}>
                    {item.opportunityTitle}
                  </Link>
                  <StatusPill status={item.status} />
                </div>
                <div className="metas">
                  <Meta icon="calendar">Starts {formatDate(item.opportunityStartAt)}</Meta>
                  <Meta icon="file">Applied {formatDate(item.appliedAt)}</Meta>
                  {item.decidedAt && <Meta icon="check">Decided {formatDate(item.decidedAt)}</Meta>}
                </div>
                {STATUS_NOTES[item.status] && (
                  <span className="small-text">{STATUS_NOTES[item.status]}</span>
                )}
                {item.message && (
                  <p className="small-text" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                    Your message: “{item.message}”
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>

        {cursor && (
          <div className="load-more">
            <button type="button" className="secondary" onClick={() => load(true)} disabled={loading}>
              Load more
            </button>
          </div>
        )}
      </section>
    </>
  )
}
