import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PostOpportunity from './PostOpportunity'
import { ngoApi } from '../../lib/ngo-api'
import { formatDate } from '../../lib/format'
import {
  Avatar, CrisisPill, EmptyState, Icon, MatchBadge, Meta, PageHeader,
  StatCard, StatusPill, Tag,
} from '../../ui'

const MAX_PAGES = 10

// All of this NGO's opportunities (the list endpoint scans with a filter,
// so a page can be empty and still have a cursor).
async function loadAllOpportunities() {
  let items = []
  let cursor = null
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
    const data = await ngoApi(`/ngo/opportunities${query}`)
    items = items.concat(data.items)
    cursor = data.nextCursor
    if (!cursor) break
  }
  return items.sort((a, b) =>
    (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1)
    || new Date(a.startAt) - new Date(b.startAt))
}

// First page of applicants per opportunity (ranked by the Volunteer backend).
async function loadApplicants(opportunities) {
  const results = await Promise.allSettled(opportunities.map((item) =>
    ngoApi(`/ngo/opportunities/${encodeURIComponent(item.opportunityId)}/applicants`)))
  const byId = {}
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      byId[opportunities[index].opportunityId] = result.value
    }
  })
  return byId
}

function RegistrationForm({ onRegistered }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    name: '', description: '', location: '', contactEmail: '',
  })

  function field(event) {
    const { name, value } = event.target
    setForm((previous) => ({ ...previous, [name]: value }))
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = await ngoApi('/ngo/registration', {
        method: 'POST',
        body: JSON.stringify({ ...form, contactEmail: form.contactEmail.trim() }),
      })
      onRegistered(data.ngo)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Register your organization</h2>
          <p>An administrator reviews every NGO before it can post opportunities.</p>
        </div>
      </div>
      <form className="form" onSubmit={submit}>
        <fieldset disabled={busy} className="form-grid">
          <label>
            Organization name
            <input name="name" value={form.name} onChange={field}
              minLength={2} maxLength={120} required />
          </label>
          <label>
            Location in Lebanon
            <input name="location" value={form.location} onChange={field}
              minLength={2} maxLength={120} required />
          </label>
          <label className="span-2">
            Organization contact email
            <input type="email" name="contactEmail" value={form.contactEmail}
              onChange={field} maxLength={254} autoComplete="email" required />
            <span className="hint">New applicants are emailed here.</span>
          </label>
          <label className="span-2">
            Description
            <textarea name="description" value={form.description} onChange={field}
              minLength={10} maxLength={2000} rows={4} required />
          </label>
          <div className="form-actions span-2">
            <button type="submit">{busy ? 'Submitting…' : 'Submit registration'}</button>
          </div>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

function OrganizationStatus({ ngo, onRefresh, busy }) {
  const pending = ngo.status === 'pending'
  return (
    <section className="card">
      <div className="org-card">
        <span className="org-mark"><Icon name="building" size={24} /></span>
        <div>
          <div className="row">
            <h2>{ngo.name}</h2>
            <StatusPill status={ngo.status} />
          </div>
          <p>{ngo.description}</p>
          <div className="metas">
            <Meta icon="pin">{ngo.location}</Meta>
            {ngo.contactEmail && <Meta icon="file">{ngo.contactEmail}</Meta>}
          </div>
          <p className="notice" style={{ marginTop: 16 }}>
            {pending
              ? 'An administrator will review your registration. You can post opportunities once it’s approved.'
              : 'Your registration was rejected. Contact an administrator.'}
          </p>
          <button type="button" className="secondary" onClick={onRefresh} disabled={busy}>
            <Icon name="refresh" size={15} /> {busy ? 'Checking…' : 'Check status'}
          </button>
        </div>
      </div>
    </section>
  )
}

function Dashboard({ ngo }) {
  const [opportunities, setOpportunities] = useState([])
  const [applicants, setApplicants] = useState({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [posting, setPosting] = useState(false)
  const [editing, setEditing] = useState(null)

  const load = useCallback(async (isActive = () => true) => {
    setLoading(true)
    setError('')
    try {
      const items = await loadAllOpportunities()
      if (!isActive()) return
      setOpportunities(items)
      const byId = await loadApplicants(items)
      if (isActive()) setApplicants(byId)
    } catch (error) {
      if (isActive()) setError(error.message)
    } finally {
      if (isActive()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void load(() => active)
    return () => { active = false }
  }, [load])

  async function close(item) {
    if (!window.confirm(
      `Close "${item.title}"? It will no longer appear in Explore opportunities.`,
    )) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await ngoApi(
        `/ngo/opportunities/${encodeURIComponent(item.opportunityId)}/close`,
        { method: 'PATCH', body: JSON.stringify({ expectedUpdatedAt: item.updatedAt }) },
      )
      setOpportunities((previous) => previous.map((post) =>
        post.opportunityId === item.opportunityId ? { ...post, status: 'closed' } : post))
      setMessage(`Closed: ${item.title}`)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const open = opportunities.filter((item) => item.status === 'open')
  const closedCount = opportunities.length - open.length
  const allApplications = Object.values(applicants).flatMap((data) => data.items || [])
  const pending = allApplications.filter((item) => item.status === 'pending')
  const filled = open.reduce((sum, item) =>
    sum + (applicants[item.opportunityId]?.acceptedCount ?? 0), 0)
  const places = open.reduce((sum, item) => sum + Number(item.capacity || 0), 0)

  const titles = Object.fromEntries(opportunities.map((item) => [item.opportunityId, item.title]))
  const bestMatched = pending
    .filter((item) => typeof item.score === 'number')
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
  const dash = loading ? '—' : null

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`Welcome back, ${ngo.name}. Here is what needs your attention.`}
        actions={(
          <>
            <button type="button" className="on-dark" onClick={() => load()} disabled={loading}>
              <Icon name="refresh" size={15} /> Refresh
            </button>
            <button
              type="button"
              className="on-dark"
              onClick={() => { setEditing(null); setPosting((value) => !value) }}
            >
              <Icon name={posting ? 'x' : 'plus'} size={15} />
              {posting ? 'Close form' : 'Post opportunity'}
            </button>
          </>
        )}
      >
        <StatCard icon="briefcase" label="Open opportunities"
          value={dash ?? open.length} note={`${closedCount} closed`} />
        <StatCard icon="file" label="Applications"
          value={dash ?? allApplications.length} note={`${pending.length} pending`} />
        <StatCard icon="hourglass" label="Pending review" tone={pending.length ? 'amber' : undefined}
          value={dash ?? pending.length} note="Expire after 48 h with no answer" />
        <StatCard icon="users" label="Places filled"
          value={dash ?? `${filled}/${places}`} note="Across open opportunities" />
      </PageHeader>

      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      {posting && (
        <PostOpportunity
          onCancel={() => setPosting(false)}
          onCreated={() => { void load() }}
        />
      )}
      {editing && (
        <PostOpportunity
          key={editing.opportunityId}
          opportunity={editing}
          onCancel={() => setEditing(null)}
          onSaved={(updated) => {
            setOpportunities((previous) => previous.map((item) =>
              item.opportunityId === updated.opportunityId ? updated : item))
            setEditing(null)
            setMessage(`Updated: ${updated.title}`)
          }}
        />
      )}

      <div className="columns">
        <section className="card">
          <div className="card-head">
            <h2>My opportunities</h2>
            <span className="small-text">{opportunities.length} total</span>
          </div>

          {loading && <p className="muted">Loading your opportunities…</p>}
          {!loading && opportunities.length === 0 && (
            <EmptyState icon="briefcase" title="No opportunities yet">
              Use “Post opportunity” to publish your first one.
            </EmptyState>
          )}

          <div className="list">
            {!loading && opportunities.map((item) => {
              const data = applicants[item.opportunityId]
              const accepted = data?.acceptedCount ?? 0
              const count = data?.items?.length ?? 0
              const isFull = accepted >= Number(item.capacity)
              return (
                <div className="list-row" key={item.opportunityId}>
                  <div className="list-row-main">
                    <div className="list-row-title">
                      <Link className="title-link" to={`/opportunities/${encodeURIComponent(item.opportunityId)}`} state={{ opportunity: item }}>{item.title}</Link>
                      {item.isCrisis && <CrisisPill />}
                      <StatusPill status={item.status} />
                    </div>
                    <div className="metas">
                      <Meta icon="pin">{item.location}</Meta>
                      <Meta icon="calendar">{formatDate(item.startAt)}</Meta>
                      <Meta icon="users">
                        <span className={isFull ? 'full' : ''}>
                          {accepted} / {item.capacity} accepted{isFull ? ', full' : ''}
                        </span>
                      </Meta>
                      <Meta icon="file">
                        {data ? `${count}${data.nextCursor ? '+' : ''} applicant${count === 1 ? '' : 's'}` : 'Applicants unavailable'}
                      </Meta>
                    </div>
                    {item.skills?.length > 0 && (
                      <div className="tags">
                        {item.skills.map((skill) => <Tag key={skill}>{skill}</Tag>)}
                      </div>
                    )}
                  </div>
                  <div className="list-row-actions">
                    <Link
                      className="btn secondary small"
                      to={`/applicants?opp=${encodeURIComponent(item.opportunityId)}`}
                    >
                      Review
                    </Link>
                    {item.status === 'open' && (
                      <>
                        <button
                          type="button"
                          className="ghost small"
                          disabled={busy || Boolean(editing)}
                          onClick={() => { setPosting(false); setMessage(''); setEditing(item) }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="ghost small"
                          disabled={busy || Boolean(editing)}
                          onClick={() => close(item)}
                        >
                          Close
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <aside className="card">
          <div className="card-head">
            <div>
              <h2>Best-matched applicants</h2>
              <p>Pending applicants, ranked by AI match score.</p>
            </div>
          </div>
          {loading && <p className="muted">Ranking applicants…</p>}
          {!loading && bestMatched.length === 0 && (
            <EmptyState icon="sparkles" title="Nothing to review">
              Ranked pending applicants will show up here.
            </EmptyState>
          )}
          <div className="stack">
            {bestMatched.map((item) => (
              <div className="mini-applicant" key={item.applicationId}>
                <Avatar name={item.fullName} />
                <div style={{ minWidth: 0 }}>
                  <div className="name">{item.fullName || 'Volunteer'}</div>
                  <div className="sub">{titles[item.opportunityId] || item.opportunityTitle}</div>
                </div>
                <div className="foot">
                  <MatchBadge score={item.score} />
                  <Link to={`/applicants?opp=${encodeURIComponent(item.opportunityId)}`}>
                    Review
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </>
  )
}

export default function NgoDashboard() {
  const [ngo, setNgo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    ngoApi('/ngo/registration')
      .then((data) => { if (active) setNgo(data.ngo) })
      .catch((error) => { if (active) setError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  async function refresh() {
    setBusy(true)
    setError('')
    try {
      const data = await ngoApi('/ngo/registration')
      setNgo(data.ngo)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  if (ngo?.status === 'approved') return <Dashboard ngo={ngo} />

  return (
    <>
      <PageHeader
        eyebrow="NGO workspace"
        title="Your organization"
        subtitle="Register your NGO, then post opportunities once an administrator approves it."
      />
      {error && <p role="alert">{error}</p>}
      {loading && <p className="muted">Loading registration…</p>}
      {!loading && !error && !ngo && <RegistrationForm onRegistered={setNgo} />}
      {ngo && <OrganizationStatus ngo={ngo} onRefresh={refresh} busy={busy} />}
    </>
  )
}
