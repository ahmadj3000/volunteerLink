import { useEffect, useState } from 'react'
import { ngoApi } from '../../lib/ngo-api'
import { EmptyState, Icon, Meta, PageHeader, StatCard, StatusPill } from '../../ui'

export default function AdminDashboard() {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    ngoApi('/admin/ngos')
      .then((data) => {
        if (active) {
          setItems(data.items)
          setCursor(data.nextCursor)
        }
      })
      .catch((error) => { if (active) setError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  async function load(more = false) {
    setBusy(true)
    setError('')
    try {
      const query = more && cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
      const data = await ngoApi(`/admin/ngos${query}`)
      setItems((previous) => more ? [...previous, ...data.items] : data.items)
      setCursor(data.nextCursor)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function decide(ngoId, status) {
    setBusy(true)
    setError('')
    try {
      const data = await ngoApi(`/admin/ngos/${encodeURIComponent(ngoId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setItems((previous) => previous.map(
        (item) => item.ngoId === ngoId ? data.ngo : item
      ))
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const count = (status) => items.filter((ngo) => ngo.status === status).length
  const ordered = [...items].sort((a, b) =>
    (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1))

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="NGO approvals"
        subtitle="Only approved organizations can publish opportunities."
        actions={(
          <button type="button" className="on-dark" onClick={() => load()} disabled={loading || busy}>
            <Icon name="refresh" size={15} /> Refresh
          </button>
        )}
      >
        <StatCard icon="hourglass" label="Waiting for review" tone={count('pending') ? 'amber' : undefined}
          value={loading ? '—' : count('pending')} />
        <StatCard icon="check" label="Approved" value={loading ? '—' : count('approved')} />
        <StatCard icon="x" label="Rejected" value={loading ? '—' : count('rejected')} />
      </PageHeader>

      {error && <p role="alert">{error}</p>}

      <section className="card">
        <div className="card-head"><h2>Registrations</h2></div>
        {loading && <p className="muted">Loading…</p>}
        {!loading && items.length === 0 && (
          <EmptyState icon="building" title="No registrations yet" />
        )}
        <div className="list">
          {ordered.map((ngo) => (
            <div className="list-row" key={ngo.ngoId}>
              <div className="list-row-main">
                <div className="list-row-title">
                  {ngo.name}
                  <StatusPill status={ngo.status} />
                </div>
                <p className="small-text" style={{ margin: 0 }}>{ngo.description}</p>
                <div className="metas">
                  <Meta icon="pin">{ngo.location}</Meta>
                  {ngo.contactEmail && <Meta icon="file">{ngo.contactEmail}</Meta>}
                </div>
              </div>
              {ngo.status === 'pending' && (
                <div className="list-row-actions">
                  <button className="small" disabled={busy} onClick={() => decide(ngo.ngoId, 'approved')}>
                    <Icon name="check" size={14} /> Approve
                  </button>
                  <button className="danger small" disabled={busy} onClick={() => decide(ngo.ngoId, 'rejected')}>
                    <Icon name="x" size={14} /> Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
        {cursor && (
          <div className="load-more">
            <button className="secondary" disabled={loading || busy} onClick={() => load(true)}>
              Load more
            </button>
          </div>
        )}
      </section>
    </>
  )
}
