import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ngoApi } from '../../lib/ngo-api'
import { volunteerApi } from '../../lib/volunteer-api'
import { formatDate } from '../../lib/format'
import ApplyButton from '../ahmad/ApplyButton'
import PostOpportunity from '../malek/PostOpportunity'
import {
  CrisisPill, EmptyState, Icon, PageHeader, StatusPill, Tag,
} from '../../ui'

// Opportunity detail page (Tarek's design, ported to the shared UI).
// There is no "get one opportunity" route, so the page uses the copy handed over
// by the list that linked here and, on a direct visit, pages through the same list
// endpoints the other pages use. Every value shown comes from an API.

const MAX_PAGES = 20
const SKILL_MAX = 40 // profile skill limit (backend/volunteer/profiles.py)
const SKILLS_MAX = 30

async function findInPages(fetchPage, id) {
  let cursor = null
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await fetchPage(cursor)
    const hit = (data.items || []).find((item) => item.opportunityId === id)
    if (hit) return hit
    if (!data.nextCursor) return null
    cursor = data.nextCursor
  }
  return null
}

const withCursor = (path, cursor) => (cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path)

// Weekday/weekend and daytime/evening, in Lebanon time.
function slotOf(startAt) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Beirut', weekday: 'short', hour: 'numeric', hourCycle: 'h23',
  }).formatToParts(new Date(startAt))
  const day = parts.find((p) => p.type === 'weekday')?.value
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
  const words = [day === 'Sat' || day === 'Sun' ? 'weekends' : 'weekdays']
  if (hour >= 17) words.push('evenings')
  return words
}

function slotLabel(startAt) {
  const slot = slotOf(startAt)
  return `${slot[0] === 'weekends' ? 'Weekend' : 'Weekday'} ${slot.includes('evenings') ? 'evening' : 'daytime'}`
}

function availabilityFits(availability, startAt) {
  const wanted = (availability || []).filter((a) => a !== 'emergency')
  if (!wanted.length) return null
  const slot = slotOf(startAt)
  return wanted.includes(slot[0]) || (slot.includes('evenings') && wanted.includes('evenings'))
}

function tierOf(score) {
  if (score >= 0.7) return ['Strong match', 'pill-green']
  if (score >= 0.55) return ['Good match', 'pill-green']
  if (score >= 0.4) return ['Fair match', 'pill-amber']
  return ['Low match', 'pill-grey']
}

function duration(o) {
  const hours = (new Date(o.endAt) - new Date(o.startAt)) / 3_600_000
  if (!Number.isFinite(hours) || hours <= 0) return null
  if (hours < 24) return `${Math.round(hours * 10) / 10} hours`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'}`
}

function Fact({ icon, label, children }) {
  return (
    <div className="fact">
      <Icon name={icon} size={16} />
      <div>
        <div className="fact-label">{label}</div>
        <div className="fact-value">{children}</div>
      </div>
    </div>
  )
}

function Criterion({ met, title, children }) {
  const state = met === null ? 'unknown' : met ? 'yes' : 'no'
  return (
    <li className="criterion">
      <span className={`criterion-mark ${state}`} aria-label={met === null ? 'Not compared' : met ? 'Met' : 'Not met'}>
        <Icon name={met === null ? 'x' : met ? 'check' : 'x'} size={12} />
      </span>
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
    </li>
  )
}

// "How you match": x of y skills, matched vs missing with one-tap add, availability and location.
function HowYouMatch({ opportunity: o, profile, score, onAddSkill, adding }) {
  const mine = new Set((profile.skills || []).map((s) => s.toLowerCase()))
  const skills = o.skills || []
  const matched = skills.filter((s) => mine.has(s.toLowerCase()))
  const missing = skills.filter((s) => !mine.has(s.toLowerCase()))
  const chosen = (profile.availability || []).filter((a) => a !== 'emergency')
  const fits = availabilityFits(profile.availability, o.startAt)
  const sameCity = profile.location
    ? o.location?.toLowerCase().includes(profile.location.toLowerCase())
      || profile.location.toLowerCase().includes(o.location?.toLowerCase())
    : null
  const hasScore = typeof score === 'number'
  const [tier, tone] = hasScore ? tierOf(score) : []
  const full = (profile.skills || []).length >= SKILLS_MAX

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>How you match</h2>
          <p>Compared with your volunteer profile.</p>
        </div>
        {hasScore && <span className={`pill ${tone}`}>{tier}</span>}
      </div>

      <div className="match-summary">
        {hasScore && <span className="match-score">{score.toFixed(2)}</span>}
        <p>
          {skills.length > 0
            ? <><strong>{matched.length} of {skills.length} skills</strong> match your profile</>
            : 'This opportunity lists no specific skills.'}
          {hasScore && <span className="small-text"> · AI match score (cosine similarity, Titan embeddings)</span>}
        </p>
      </div>
      {!hasScore && (
        <p className="small-text">No AI match score: scores are only given for open opportunities that have not started.</p>
      )}

      {skills.length > 0 && (
        <div className="skill-box">
          {matched.length > 0 && (
            <div>
              <div className="fact-label">On your profile</div>
              <div className="tags">
                {matched.map((s) => (
                  <span key={s} className="skill-chip on"><Icon name="check" size={12} />{s}</span>
                ))}
              </div>
            </div>
          )}
          {missing.length > 0 && (
            <div>
              <div className="fact-label">Missing from your profile</div>
              <div className="tags">
                {missing.map((s) => {
                  const tooLong = s.trim().length > SKILL_MAX
                  return (
                    <button
                      key={s}
                      type="button"
                      className="skill-chip add"
                      disabled={adding || tooLong || full}
                      title={tooLong ? `Profile skills can be up to ${SKILL_MAX} characters` : full ? `Up to ${SKILLS_MAX} skills` : undefined}
                      aria-label={`Add ${s} to your profile`}
                      onClick={() => onAddSkill(s)}
                    >
                      <Icon name="plus" size={12} />{s}
                    </button>
                  )
                })}
              </div>
              <span className="small-text">Have one of these? Add it to your profile in one tap.</span>
            </div>
          )}
        </div>
      )}

      <ul className="criteria">
        <Criterion met={fits} title="Availability">
          {fits === null
            ? 'You have not chosen days or times on your profile.'
            : fits
              ? `${slotLabel(o.startAt)} fits your ${chosen.join(', ')} availability.`
              : `${slotLabel(o.startAt)} is outside your ${chosen.join(', ')} availability.`}
        </Criterion>
        <Criterion met={sameCity} title="Location">
          {sameCity === null
            ? 'Add a location to your profile to compare.'
            : sameCity
              ? `${o.location}, same as your profile.`
              : `${o.location}. Your profile says ${profile.location}.`}
        </Criterion>
      </ul>

      <Link className="text-link" to="/profile">Edit your profile</Link>
    </section>
  )
}

export default function OpportunityDetail({ isVolunteer = false, isNgo = false }) {
  const { opportunityId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const seed = location.state?.opportunity?.opportunityId === opportunityId ? location.state.opportunity : null
  const fullSeed = seed && seed.description !== undefined ? seed : null

  const [opportunity, setOpportunity] = useState(fullSeed)
  const [own, setOwn] = useState(null) // the NGO's own copy (status + updatedAt), only for the owner
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [profile, setProfile] = useState(undefined) // undefined = loading, null = none
  const [score, setScore] = useState(null)
  const [application, setApplication] = useState(null)
  const [applicants, setApplicants] = useState(null)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const addingRef = useRef(false)

  const loadScore = useCallback(async () => {
    try {
      const recs = await volunteerApi('/me/recommendations?limit=50')
      const hit = (recs.items || []).find((i) => i.opportunityId === opportunityId)
      setScore(recs.ranked && typeof hit?.score === 'number' ? hit.score : null)
    } catch {
      setScore(null)
    }
  }, [opportunityId])

  // The opportunity itself (and, for an NGO, whether they own it).
  useEffect(() => {
    let active = true
    async function load() {
      try {
        let ownCopy = null
        if (isNgo) {
          ownCopy = await findInPages((c) => ngoApi(withCursor('/ngo/opportunities', c)), opportunityId).catch(() => null)
        }
        let item = ownCopy
        if (!item && !fullSeed) {
          item = await findInPages((c) => ngoApi(withCursor('/opportunities', c)), opportunityId)
        }
        if (!active) return
        if (ownCopy) setOwn(ownCopy)
        if (item) setOpportunity(item)
        else if (!fullSeed) setError('This opportunity was not found. It may be closed or removed.')
      } catch (err) {
        if (active) setError(err.message)
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [opportunityId, isNgo, fullSeed])

  // Volunteer extras: profile, AI score, and their application for this opportunity.
  useEffect(() => {
    if (!isVolunteer) return
    let active = true
    volunteerApi('/me/profile')
      .then((p) => { if (active) setProfile(p) })
      .catch((err) => { if (active) setProfile(err.status === 404 ? null : { error: err.message }) })
    void loadScore()
    findInPages((c) => volunteerApi(withCursor('/me/applications', c)), opportunityId)
      .then((app) => { if (active) setApplication(app) })
      .catch(() => {})
    return () => { active = false }
  }, [isVolunteer, opportunityId, loadScore])

  // Owner extras: applicant counts and accepted / capacity.
  useEffect(() => {
    if (!own) return
    let active = true
    ngoApi(`/ngo/opportunities/${encodeURIComponent(opportunityId)}/applicants`)
      .then((data) => { if (active) setApplicants(data) })
      .catch(() => { if (active) setApplicants(null) })
    return () => { active = false }
  }, [own, opportunityId])

  async function addSkill(skill) {
    if (addingRef.current || !profile || profile.error) return
    addingRef.current = true
    setAdding(true)
    setNotice('')
    try {
      // PUT replaces the profile, so send every field the volunteer already has.
      const body = { fullName: profile.fullName }
      if (profile.location) body.location = profile.location
      if (profile.bio) body.bio = profile.bio
      if (profile.availability?.length) body.availability = profile.availability
      body.skills = [...(profile.skills || []), skill.trim().toLowerCase()]
      const saved = await volunteerApi('/me/profile', { method: 'PUT', body: JSON.stringify(body) })
      setProfile(saved)
      setNotice(`Added “${skill}” to your profile. Your match score is being updated.`)
      await loadScore()
    } catch (err) {
      setNotice('')
      setError(err.message)
    } finally {
      addingRef.current = false
      setAdding(false)
    }
  }

  async function close(o) {
    if (!window.confirm(`Close "${o.title}"? It will no longer appear in Explore opportunities.`)) return
    setBusy(true)
    setError('')
    try {
      await ngoApi(`/ngo/opportunities/${encodeURIComponent(o.opportunityId)}/close`, {
        method: 'PATCH',
        body: JSON.stringify({ expectedUpdatedAt: o.updatedAt }),
      })
      setOwn((previous) => ({ ...previous, status: 'closed' }))
      setNotice(`Closed: ${o.title}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const back = (
    <button
      type="button"
      className="on-dark"
      onClick={() => (location.key !== 'default' ? navigate(-1) : navigate('/'))}
    >
      <Icon name="arrow" size={15} className="flip" /> Back
    </button>
  )

  if (!opportunity) {
    return (
      <>
        <PageHeader eyebrow="Opportunity" title={seed?.title || 'Opportunity'} subtitle={seed?.location} actions={back} />
        {loading ? <p className="muted">Loading opportunity…</p> : (
          <EmptyState icon="compass" title="Opportunity not available">
            {error || 'It may be closed or removed.'}
          </EmptyState>
        )}
      </>
    )
  }

  const o = own ? { ...opportunity, ...own } : opportunity
  const status = own?.status
  const started = new Date(o.startAt) <= new Date()
  const dur = duration(o)
  const counts = applicants?.items
    ? ['pending', 'accepted', 'rejected'].map((s) => [s, applicants.items.filter((a) => a.status === s).length])
    : null

  return (
    <>
      <PageHeader eyebrow="Opportunity" title={o.title} subtitle={o.location} actions={back} />

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {editing && own && (
        <PostOpportunity
          key={o.updatedAt}
          opportunity={o}
          onCancel={() => setEditing(false)}
          onSaved={(updated) => {
            setOwn(updated)
            setOpportunity(updated)
            setEditing(false)
            setNotice(`Updated: ${updated.title}`)
          }}
        />
      )}

      <div className="columns detail">
        <div className="stack" style={{ gap: 22 }}>
          <section className="card">
            <div className="card-head"><h2>About this opportunity</h2></div>
            {(o.isCrisis || (status && status !== 'open')) && (
              <div className="row" style={{ marginBottom: 12 }}>
                {o.isCrisis && <CrisisPill />}
                {status && status !== 'open' && <StatusPill status={status} />}
              </div>
            )}
            {o.description && <p className="detail-description">{o.description}</p>}
            {o.skills?.length > 0 ? (
              <>
                <div className="fact-label" style={{ marginTop: 16 }}>Skills needed</div>
                <div className="tags">{o.skills.map((s) => <Tag key={s}>{s}</Tag>)}</div>
              </>
            ) : (
              <p className="small-text">No specific skills required.</p>
            )}
          </section>

          {isVolunteer && profile === undefined && <p className="muted">Loading how you match…</p>}
          {isVolunteer && profile === null && (
            <p className="notice">
              <Link to="/profile">Create your profile</Link> to see how you match and to apply.
            </p>
          )}
          {isVolunteer && profile?.error && <p role="alert">{profile.error}</p>}
          {isVolunteer && profile && !profile.error && (
            <HowYouMatch opportunity={o} profile={profile} score={score} onAddSkill={addSkill} adding={adding} />
          )}
        </div>

        <aside className="card detail-side">
          <div>
            <div className="detail-day">{formatDate(o.startAt, false)}</div>
            <div className="small-text">
              {new Date(o.startAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
              {' to '}
              {formatDate(o.endAt)}
            </div>
          </div>
          <div className="facts">
            {dur && <Fact icon="hourglass" label="Duration">{dur}</Fact>}
            <Fact icon="pin" label="Location">{o.location}</Fact>
            <Fact icon="users" label="Places">
              {applicants
                ? `${applicants.acceptedCount} of ${applicants.capacity} accepted`
                : `${o.capacity} volunteer${Number(o.capacity) === 1 ? '' : 's'}`}
            </Fact>
            <Fact icon="calendar" label="When">{slotLabel(o.startAt)}</Fact>
          </div>

          {isVolunteer && (application ? (
            <div className="side-block">
              <div className="row">
                <strong className="spacer">Your application</strong>
                <StatusPill status={application.status} />
              </div>
              <span className="small-text">
                Applied {formatDate(application.appliedAt)}
                {application.decidedAt && `, decided ${formatDate(application.decidedAt)}`}
              </span>
              {application.message && <p className="small-text" style={{ margin: 0 }}>“{application.message}”</p>}
            </div>
          ) : started ? (
            <p className="small-text side-block">This opportunity has started and is no longer taking applications.</p>
          ) : (
            <div className="side-block side-apply"><ApplyButton opportunity={o} /></div>
          ))}

          {own && (
            <div className="side-block">
              {counts && (
                <div className="count-grid">
                  {counts.map(([s, n]) => (
                    <div key={s}>
                      <strong>{n}{applicants.nextCursor ? '+' : ''}</strong>
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
              )}
              <Link className="btn" to={`/applicants?opp=${encodeURIComponent(o.opportunityId)}`}>
                <Icon name="users" size={15} /> Review applicants
              </Link>
              {status === 'open' ? (
                <div className="row">
                  <button type="button" className="ghost small spacer" disabled={busy || editing} onClick={() => setEditing(true)}>
                    Edit
                  </button>
                  <button type="button" className="ghost small spacer" disabled={busy || editing} onClick={() => close(o)}>
                    Close
                  </button>
                </div>
              ) : (
                <span className="small-text">Closed. It no longer appears to volunteers.</span>
              )}
            </div>
          )}

          {!isVolunteer && !own && (
            <span className="small-text side-block">Volunteers can apply from this page.</span>
          )}
        </aside>
      </div>
    </>
  )
}
