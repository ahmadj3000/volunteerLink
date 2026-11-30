import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ngoApi } from '../../lib/ngo-api'
import ApplyButton from '../ahmad/ApplyButton'
import { formatDate } from '../../lib/format'
import { CrisisPill, EmptyState, Icon, Meta, PageHeader, Tag } from '../../ui'

export default function Opportunities({ isVolunteer = false }) {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [testBusy, setTestBusy] = useState(false)
  const [testResult, setTestResult] = useState(null)
  const [testError, setTestError] = useState('')

  useEffect(() => {
    let active = true

    ngoApi('/opportunities')
      .then((data) => {
        if (!active) return
        setItems(data.items)
        setCursor(data.nextCursor)
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  async function load(more = false) {
    setLoading(true)
    setError('')

    try {
      const path = more && cursor
        ? `/opportunities?cursor=${encodeURIComponent(cursor)}`
        : '/opportunities'

      const data = await ngoApi(path)

      setItems((previous) => {
        const combined = more ? [...previous, ...data.items] : data.items

        return [...new Map(
          combined.map((item) => [item.opportunityId, item]),
        ).values()]
      })

      setCursor(data.nextCursor)
    } catch (error) {
      setError(error.message)
    } finally {
      setLoading(false)
    }
  }

  async function testBackend(endpoint) {
    setTestBusy(true)
    setTestResult(null)
    setTestError('')

    try {
      setTestResult(await ngoApi(endpoint))
    } catch (error) {
      setTestError(error.message)
    } finally {
      setTestBusy(false)
    }
  }

  const crisisCount = items.filter((item) => item.isCrisis).length

  return (
    <>
      <PageHeader
        eyebrow="Find your next way to help"
        title="Opportunities across Lebanon"
        subtitle="Open opportunities from approved NGOs. Urgent crisis-response roles are flagged in red."
        actions={(
          <button type="button" className="on-dark" onClick={() => load()} disabled={loading}>
            <Icon name="refresh" size={15} /> Refresh
          </button>
        )}
      >
        {!loading && !error && (
          <>
            <div className="stat-card">
              <div className="stat-label"><span className="stat-icon"><Icon name="briefcase" size={15} /></span>Open now</div>
              <div className="stat-value">{items.length}{cursor ? '+' : ''}</div>
            </div>
            <div className={`stat-card ${crisisCount ? 'tone-red' : ''}`}>
              <div className="stat-label"><span className="stat-icon"><Icon name="alert" size={15} /></span>Crisis response</div>
              <div className="stat-value">{crisisCount}</div>
            </div>
          </>
        )}
      </PageHeader>

      {error && <p role="alert">{error}</p>}
      {loading && <p className="muted">Loading opportunities…</p>}

      {!loading && !error && items.length === 0 && (
        <EmptyState icon="compass" title="No open opportunities on this page">
          {cursor
            ? 'Choose Load more to check the next page.'
            : 'Check back when an NGO posts an opportunity.'}
        </EmptyState>
      )}

      <div className="card-grid">
        {items.map((item) => (
          <article key={item.opportunityId} className={`opp-card ${item.isCrisis ? 'crisis' : ''}`}>
            {item.isCrisis && <CrisisPill />}
            <h3><Link className="title-link" to={`/opportunities/${encodeURIComponent(item.opportunityId)}`} state={{ opportunity: item }}>{item.title}</Link></h3>
            <p className="desc">{item.description}</p>
            <div className="metas">
              <Meta icon="pin">{item.location}</Meta>
              <Meta icon="calendar">{formatDate(item.startAt)}</Meta>
              <Meta icon="users">{item.capacity} places</Meta>
            </div>
            <div className="tags">
              {item.skills?.length
                ? item.skills.map((skill) => <Tag key={skill}>{skill}</Tag>)
                : <span className="small-text">No specific skills required</span>}
            </div>
            <div className="opp-card-foot">
              <span className="small-text">Ends {formatDate(item.endAt)}</span>
              {isVolunteer && <ApplyButton opportunity={item} />}
            </div>
          </article>
        ))}
      </div>

      {cursor && (
        <div className="load-more">
          <button type="button" className="secondary" onClick={() => load(true)} disabled={loading}>
            Load more
          </button>
        </div>
      )}

      {import.meta.env.DEV && (
        <section className="card">
          <div className="card-head"><h2>Local backend connection test</h2></div>
          <div className="row">

          <button
            type="button"
            onClick={() => testBackend('/me')}
            disabled={testBusy}
          >
            Test authenticated backend
          </button>

          <button
            type="button"
            onClick={() => testBackend('/ngo/access')}
            disabled={testBusy}
          >
            Test NGO access
          </button>

          <button
            type="button"
            onClick={() => testBackend('/admin/access')}
            disabled={testBusy}
          >
            Test admin access
          </button>
          </div>

          {testError && <p role="alert">{testError}</p>}

          {testResult && (
            <pre
              style={{
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
              }}
            >
              {JSON.stringify(testResult, null, 2)}
            </pre>
          )}
        </section>
      )}
    </>
  )
}