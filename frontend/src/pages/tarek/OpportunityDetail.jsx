import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeftIcon,
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  MapPinIcon,
  MinusIcon,
  PlusIcon,
  UsersRoundIcon,
  XIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { CrisisBadge, Empty, Loading, Notice, StatusBadge } from '@/components/bits'
import { PageHeader } from '@/components/page-header'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ngoApi } from '../../lib/ngo-api'
import { volunteerApi } from '../../lib/volunteer-api'
import ApplyButton from '../ahmad/ApplyButton'
import PostOpportunity from '../malek/PostOpportunity'

// Opportunity detail page. There is no public "get one opportunity" route, so the page
// uses the copy handed over by the list that linked here and, on a direct visit, pages
// through the same list endpoints the other pages use. Every value shown comes from an API.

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

// The words the backend uses for an opportunity's time slot, in Lebanon time
// (same rule as matching/embeddings.py availability_of).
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

function tierOf(percent) {
  if (percent >= 70) return { label: 'Strong match', tone: 'bg-secondary text-secondary-foreground' }
  if (percent >= 55) return { label: 'Good match', tone: 'bg-secondary text-secondary-foreground' }
  if (percent >= 40) return { label: 'Fair match', tone: 'bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200' }
  return { label: 'Low match', tone: 'bg-muted text-muted-foreground' }
}

const dayFmt = (iso) => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso))
const timeFmt = (iso) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

function duration(o) {
  const hours = (new Date(o.endAt) - new Date(o.startAt)) / 3_600_000
  if (!Number.isFinite(hours) || hours <= 0) return null
  if (hours < 24) return `${Math.round(hours * 10) / 10} hours`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'}`
}

function Fact({ icon, label, children }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-muted-foreground [&_svg]:size-4" aria-hidden>{icon}</span>
      <div className="grid gap-0.5">
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="text-sm leading-snug font-medium">{children}</div>
      </div>
    </div>
  )
}

function Criterion({ met, title, children }) {
  return (
    <li className="grid grid-cols-[auto_1fr] gap-3">
      <span
        className={cn(
          'mt-0.5 grid size-5 place-items-center rounded-full',
          met === null ? 'bg-muted text-muted-foreground' : met ? 'bg-primary text-primary-foreground' : 'bg-destructive/10 text-destructive',
        )}
        aria-label={met === null ? 'Not compared' : met ? 'Met' : 'Not met'}
      >
        {met === null ? <MinusIcon className="size-3" /> : met ? <CheckIcon className="size-3" /> : <XIcon className="size-3" />}
      </span>
      <div className="grid gap-0.5">
        <p className="text-sm leading-tight font-medium">{title}</p>
        <p className="text-sm leading-snug text-muted-foreground">{children}</p>
      </div>
    </li>
  )
}

// "How you match": modelled on LinkedIn's Skills Match insight (x of y skills, matched vs
// missing with one-tap add) and its How You Match checklist, plus a Workday-style tier.
function HowYouMatch({ opportunity: o, profile, score, onAddSkill, adding }) {
  const mine = new Set((profile.skills || []).map((s) => s.toLowerCase()))
  const skills = o.skills || []
  const matched = skills.filter((s) => mine.has(s.toLowerCase()))
  const missing = skills.filter((s) => !mine.has(s.toLowerCase()))
  const chosen = (profile.availability || []).filter((a) => a !== 'emergency')
  const fits = availabilityFits(profile.availability, o.startAt)
  const sameCity = profile.location
    ? o.location?.toLowerCase().includes(profile.location.toLowerCase()) ||
      profile.location.toLowerCase().includes(o.location?.toLowerCase())
    : null
  const percent = typeof score === 'number' ? Math.round(Math.max(0, Math.min(1, score)) * 100) : null
  const tier = percent === null ? null : tierOf(percent)
  const full = (profile.skills || []).length >= SKILLS_MAX

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">How you match</CardTitle>
        <CardDescription>Compared with your volunteer profile.</CardDescription>
        {tier && (
          <CardAction>
            <Badge className={cn('h-6 px-2.5', tier.tone)}>{tier.label}</Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="grid gap-[15px]">
        <div className="flex items-end gap-3">
          {percent !== null && (
            <span className="text-5xl leading-none font-semibold tabular-nums tracking-[-0.04em] text-primary">{percent}%</span>
          )}
          <p className={cn('text-sm leading-snug text-muted-foreground', percent !== null && 'pb-1')}>
            {skills.length > 0 ? (
              <>
                <span className="font-medium text-foreground">{matched.length} of {skills.length} skills</span> match your profile
              </>
            ) : (
              'This opportunity lists no specific skills.'
            )}
          </p>
        </div>
        {percent === null && (
          <p className="text-xs text-muted-foreground">
            No AI match score: scores are only given for open opportunities that have not started.
          </p>
        )}

        {skills.length > 0 && (
          <div className="grid gap-3 rounded-[10px] bg-muted/50 p-[15px]">
            {matched.length > 0 && (
              <div className="grid gap-2">
                <p className="text-xs font-medium text-muted-foreground">On your profile</p>
                <ul className="flex flex-wrap gap-1.5">
                  {matched.map((s) => (
                    <li key={s}>
                      <Badge className="h-7 gap-1 rounded-full bg-primary px-2.5 text-primary-foreground">
                        <CheckIcon aria-hidden />
                        {s}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {missing.length > 0 && (
              <div className="grid gap-2">
                <p className="text-xs font-medium text-muted-foreground">Missing from your profile</p>
                <ul className="flex flex-wrap gap-1.5">
                  {missing.map((s) => {
                    const tooLong = s.trim().length > SKILL_MAX
                    return (
                      <li key={s}>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 rounded-full border-dashed bg-card"
                          disabled={adding || tooLong || full}
                          title={tooLong ? `Profile skills can be up to ${SKILL_MAX} characters` : full ? `Up to ${SKILLS_MAX} skills` : undefined}
                          aria-label={`Add ${s} to your profile`}
                          onClick={() => onAddSkill(s)}
                        >
                          <PlusIcon aria-hidden />
                          {s}
                        </Button>
                      </li>
                    )
                  })}
                </ul>
                <p className="text-xs text-muted-foreground">Have one of these? Add it to your profile in one tap.</p>
              </div>
            )}
          </div>
        )}

        <Separator />

        <ul className="grid gap-3">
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

        <Button variant="link" className="h-auto w-fit px-0" nativeButton={false} render={<Link to="/profile" />}>
          Edit your profile
        </Button>
      </CardContent>
    </Card>
  )
}

function CloseOpportunity({ opportunity, disabled, onClosed }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function close() {
    setBusy(true)
    setError('')
    try {
      await ngoApi(`/ngo/opportunities/${encodeURIComponent(opportunity.opportunityId)}/close`, {
        method: 'PATCH',
        body: JSON.stringify({ expectedUpdatedAt: opportunity.updatedAt }),
      })
      toast.success(`Closed: ${opportunity.title}`)
      onClosed()
    } catch (err) {
      setError(err.message)
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" disabled={disabled || busy} />}>Close</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Close this opportunity?</DialogTitle>
          <DialogDescription>“{opportunity.title}” will no longer appear in Explore opportunities.</DialogDescription>
        </DialogHeader>
        {error && <Notice tone="error">{error}</Notice>}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Keep open</DialogClose>
          <DialogClose render={<Button variant="destructive" />} onClick={close}>Close opportunity</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Keyed by the id so moving from one opportunity to another starts from a clean page
// instead of showing the previous opportunity while the next one loads (or is not found).
export default function OpportunityDetail(props) {
  const { opportunityId } = useParams()
  return <OpportunityDetailPage key={opportunityId} {...props} />
}

function OpportunityDetailPage({ isVolunteer = false, isNgo = false }) {
  const { opportunityId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const seed = location.state?.opportunity?.opportunityId === opportunityId ? location.state.opportunity : null

  const [opportunity, setOpportunity] = useState(seed?.description !== undefined ? seed : null)
  const [own, setOwn] = useState(null) // the NGO's own copy (has status + updatedAt), only for the owner
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [profile, setProfile] = useState(undefined) // undefined = loading, null = none
  const [score, setScore] = useState(null)
  const [application, setApplication] = useState(null)
  const [applicants, setApplicants] = useState(null)
  const [adding, setAdding] = useState(false)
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
        if (!item && !(seed && seed.description !== undefined)) {
          item = await findInPages((c) => ngoApi(withCursor('/opportunities', c)), opportunityId)
        }
        if (!active) return
        if (ownCopy) setOwn(ownCopy)
        if (item) setOpportunity(item)
        else if (!(seed && seed.description !== undefined)) setError('This opportunity was not found. It may be closed or removed.')
      } catch (err) {
        if (active) setError(err.message)
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [opportunityId, isNgo, seed])

  // Volunteer extras: profile, AI score, and their application for this opportunity.
  useEffect(() => {
    if (!isVolunteer) return
    let active = true
    volunteerApi('/me/profile')
      .then((p) => active && setProfile(p))
      .catch((err) => active && setProfile(err.status === 404 ? null : { error: err.message }))
    void loadScore()
    findInPages((c) => volunteerApi(withCursor('/me/applications', c)), opportunityId)
      .then((app) => active && setApplication(app))
      .catch(() => {})
    return () => { active = false }
  }, [isVolunteer, opportunityId, loadScore])

  // Owner extras: applicant counts and accepted / capacity.
  useEffect(() => {
    if (!own) return
    let active = true
    ngoApi(`/ngo/opportunities/${encodeURIComponent(opportunityId)}/applicants`)
      .then((data) => active && setApplicants(data))
      .catch(() => active && setApplicants(null))
    return () => { active = false }
  }, [own, opportunityId])

  async function addSkill(skill) {
    if (addingRef.current || !profile || profile.error) return
    addingRef.current = true
    setAdding(true)
    try {
      // PUT replaces the profile, so send every field the volunteer already has.
      const body = { fullName: profile.fullName }
      if (profile.location) body.location = profile.location
      if (profile.bio) body.bio = profile.bio
      if (profile.availability?.length) body.availability = profile.availability
      body.skills = [...(profile.skills || []), skill.trim().toLowerCase()]
      const saved = await volunteerApi('/me/profile', { method: 'PUT', body: JSON.stringify(body) })
      setProfile(saved)
      toast.success(`Added "${skill}" to your profile`, { description: 'Your match score is being updated.' })
      await loadScore()
    } catch (err) {
      toast.error(err.message)
    } finally {
      addingRef.current = false
      setAdding(false)
    }
  }

  const back = (
    <Button
      variant="secondary"
      onClick={() => (location.key !== 'default' ? navigate(-1) : navigate('/explore'))}
    >
      <ArrowLeftIcon aria-hidden />
      Back
    </Button>
  )

  if (!opportunity) {
    return (
      <>
        <PageHeader title={seed?.title || 'Opportunity'} subtitle={seed?.location} action={back} />
        {loading ? <Loading variant="dashboard" rows={2}>Loading opportunity…</Loading> : (
          <Empty title="Opportunity not available">
            {error || 'It may be closed or removed.'}{' '}
            <Link to="/explore" className="font-medium text-primary underline-offset-4 hover:underline">Explore opportunities</Link>
          </Empty>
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
      <PageHeader title={o.title} subtitle={o.location} action={back} />

      <div className="grid gap-[15px] xl:grid-cols-[1fr_360px] xl:items-start">
        <div className="grid gap-[15px]">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">About this opportunity</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-[15px]">
              {(o.isCrisis || (status && status !== 'open')) && (
                <div className="flex flex-wrap gap-2">
                  {o.isCrisis && <CrisisBadge />}
                  {status && status !== 'open' && <StatusBadge status={status} />}
                </div>
              )}
              {o.description && (
                <p className="max-w-[65ch] text-base leading-relaxed whitespace-pre-wrap">{o.description}</p>
              )}
              {o.skills?.length > 0 ? (
                <div className="grid gap-2">
                  <p className="text-sm font-medium">Skills needed</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {o.skills.map((s) => (
                      <li key={s} className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">{s}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No specific skills required.</p>
              )}
            </CardContent>
          </Card>

          {isVolunteer && profile === undefined && <Loading rows={1}>Loading how you match…</Loading>}
          {isVolunteer && profile === null && (
            <Notice>
              <Link to="/profile" className="font-medium underline underline-offset-4">Create your profile</Link>{' '}
              to see how you match and to apply.
            </Notice>
          )}
          {isVolunteer && profile?.error && <Notice tone="error">{profile.error}</Notice>}
          {isVolunteer && profile && !profile.error && (
            <HowYouMatch opportunity={o} profile={profile} score={score} onAddSkill={addSkill} adding={adding} />
          )}
        </div>

        <div className="order-first grid gap-[15px] xl:sticky xl:top-[15px] xl:order-none">
          <Card>
            <CardContent className="grid gap-[15px]">
              <div className="grid gap-0.5">
                <p className="text-2xl leading-tight font-semibold tracking-[-0.02em]">{dayFmt(o.startAt)}</p>
                <p className="text-sm text-muted-foreground">
                  {timeFmt(o.startAt)} to {dayFmt(o.endAt) === dayFmt(o.startAt) ? timeFmt(o.endAt) : `${dayFmt(o.endAt)}, ${timeFmt(o.endAt)}`}
                </p>
              </div>
              <div className="grid gap-3">
                {dur && <Fact icon={<ClockIcon />} label="Duration">{dur}</Fact>}
                <Fact icon={<MapPinIcon />} label="Location">{o.location}</Fact>
                <Fact icon={<UsersRoundIcon />} label="Places">
                  {applicants
                    ? `${applicants.acceptedCount} of ${applicants.capacity} accepted`
                    : `${o.capacity} volunteer${Number(o.capacity) === 1 ? '' : 's'}`}
                </Fact>
                <Fact icon={<CalendarIcon />} label="When">{slotLabel(o.startAt)}</Fact>
              </div>

              <Separator />

              {isVolunteer && (application ? (
                <div className="grid gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">Your application</p>
                    <StatusBadge status={application.status} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Applied {formatDate(application.appliedAt)}
                    {application.decidedAt && `, decided ${formatDate(application.decidedAt)}`}
                  </p>
                  {application.message && <p className="text-sm whitespace-pre-wrap text-muted-foreground">“{application.message}”</p>}
                </div>
              ) : started ? (
                <p className="text-sm text-muted-foreground">This opportunity has started and is no longer taking applications.</p>
              ) : (
                <div className="grid [&_button]:w-full">
                  <ApplyButton opportunity={o} />
                </div>
              ))}

              {own && (
                <div className="grid gap-[15px]">
                  {counts && (
                    <div className="grid grid-cols-3 gap-2 text-center">
                      {counts.map(([s, n]) => (
                        <div key={s} className="rounded-[10px] bg-muted p-2.5">
                          <p className="text-lg leading-none font-semibold tabular-nums">{n}{applicants.nextCursor ? '+' : ''}</p>
                          <p className="mt-1 text-xs capitalize text-muted-foreground">{s}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {status === 'open' ? (
                    <div className="grid gap-2">
                      <Button onClick={() => navigate('/applicants', { state: { opportunityId: o.opportunityId } })}>
                        Review applicants
                      </Button>
                      <div className="grid grid-cols-2 gap-2 [&_button]:w-full">
                        <PostOpportunity
                          key={o.updatedAt}
                          opportunity={o}
                          onSaved={(updated) => { setOwn(updated); setOpportunity(updated) }}
                          trigger={<Button variant="outline">Edit</Button>}
                        />
                        <CloseOpportunity
                          opportunity={o}
                          onClosed={() => setOwn((prev) => ({ ...prev, status: 'closed' }))}
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Closed. It no longer appears to volunteers.</p>
                  )}
                </div>
              )}

              {!isVolunteer && !own && (
                <p className="text-sm text-muted-foreground">Volunteers can apply from this page.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  )
}
