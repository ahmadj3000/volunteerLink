import { useMemo, useState } from "react"
import {
  BookmarkCheckIcon,
  CalendarCheck2Icon,
  CompassIcon,
  SparklesIcon,
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Empty, MatchScore, Notice, StatusBadge } from "@/components/bits"
import { ApplyButton, OpportunityRow, useNgoName } from "@/components/opportunity"
import { PageHeader } from "@/components/page-header"
import { SkillsInput } from "@/components/skills-input"
import { formatDate, formatDateTime } from "@/lib/format"
import { isRecommendable, profileIsEmpty, score } from "@/lib/match"
import { AVAILABILITY, type ApplicationStatus, type Availability, type Opportunity, type Profile } from "@/data/types"
import { NOW, useStore } from "@/store"

function useMe() {
  const { state } = useStore()
  const profile = state.volunteers.find((v) => v.volunteerId === state.volunteerId)
  const myApps = state.applications.filter((a) => a.volunteerId === state.volunteerId)
  return { profile, myApps }
}

/** Mirrors GET /me/recommendations: open, not started, ranked by score; soonest-first fallback. */
function useRecommendations(limit = 10) {
  const { state } = useStore()
  const { profile } = useMe()
  return useMemo(() => {
    const open = state.opportunities.filter((o) => isRecommendable(o, NOW))
    if (!profile || profileIsEmpty(profile)) {
      const items = [...open].sort((a, b) => a.startAt.localeCompare(b.startAt)).slice(0, limit)
      return { items: items.map((o) => ({ o, score: null as number | null })), ranked: false }
    }
    const items = open
      .map((o) => ({ o, score: score(profile, o) as number | null }))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.o.opportunityId.localeCompare(b.o.opportunityId))
      .slice(0, limit)
    return { items, ranked: true }
  }, [state.opportunities, profile, limit])
}

function ViewAll({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="link" size="sm" className="h-auto px-0" onClick={onClick}>
      View all
    </Button>
  )
}

export function VolunteerDashboard() {
  const { state, dispatch } = useStore()
  const { profile, myApps } = useMe()
  const recs = useRecommendations(4)
  const open = state.opportunities
    .filter((o) => o.status === "open")
    .sort((a, b) => a.startAt.localeCompare(b.startAt))
  const firstName = profile?.fullName.split(" ")[0]
  const best = recs.ranked ? recs.items[0] : undefined

  return (
    <div className="grid gap-[15px]">
      <PageHeader
        title="Dashboard"
        subtitle={firstName ? `Welcome back, ${firstName}. Here is what is open near you.` : "Welcome to VolunteerLink."}
        stats={[
          {
            label: "Open opportunities",
            value: open.length,
            note: `${open.filter((o) => o.isCrisis).length} urgent crisis response`,
            icon: CompassIcon,
          },
          {
            label: "My applications",
            value: myApps.length,
            note: `${myApps.filter((a) => a.status === "pending").length} waiting for a decision`,
            icon: BookmarkCheckIcon,
          },
          {
            label: "Accepted",
            value: myApps.filter((a) => a.status === "accepted").length,
            note: "Confirmed places",
            icon: CalendarCheck2Icon,
          },
          {
            label: "Best match",
            value: best?.score != null ? `${Math.round(best.score * 100)}%` : "None",
            note: best ? best.o.title : "Complete your profile to get matches",
            icon: SparklesIcon,
          },
        ]}
      />

      <div className="grid gap-[15px] xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Open opportunities</CardTitle>
            <CardAction>
              <ViewAll onClick={() => dispatch({ type: "go", page: "explore" })} />
            </CardAction>
          </CardHeader>
          <CardContent className="-mx-2 grid gap-1">
            {open.slice(0, 4).map((o) => (
              <OpportunityRow key={o.opportunityId} opportunity={o} actions={<ApplyButton opportunity={o} />} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Recommended for you</CardTitle>
            <CardAction>
              <ViewAll onClick={() => dispatch({ type: "go", page: "recommendations" })} />
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-2">
            {!recs.ranked && (
              <Notice>Add skills to your profile to see personal matches.</Notice>
            )}
            {recs.items.map(({ o, score }) => (
              <RecCard key={o.opportunityId} opportunity={o} score={score} />
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function RecCard({ opportunity: o, score }: { opportunity: Opportunity; score: number | null }) {
  const ngoName = useNgoName()
  const { dispatch } = useStore()
  return (
    <div className="grid gap-3 rounded-[10px] border bg-background/50 p-[15px]">
      <div className="grid gap-0.5">
        <button
          type="button"
          onClick={() => dispatch({ type: "view", opportunityId: o.opportunityId })}
          className="text-left leading-tight font-medium tracking-[-0.005em] underline-offset-4 hover:text-primary hover:underline"
        >
          {o.title}
        </button>
        <p className="text-sm leading-snug text-muted-foreground">
          {ngoName(o.ngoId)}, {formatDate(o.startAt)}
        </p>
      </div>
      <div className="flex items-center justify-between gap-2">
        <MatchScore value={score} />
        <ApplyButton opportunity={o} size="sm" />
      </div>
    </div>
  )
}

export function ExplorePage() {
  const { state } = useStore()
  const open = state.opportunities
    .filter((o) => o.status === "open")
    .sort((a, b) => a.startAt.localeCompare(b.startAt))
  return (
    <div className="grid gap-[15px]">
      <PageHeader title="Explore opportunities" subtitle="Every open opportunity from approved NGOs, soonest first." />
      <Card>
        <CardContent className="-mx-2 grid gap-1">
          {open.length === 0 ? (
            <Empty title="No open opportunities right now">Check back when an NGO posts a new one.</Empty>
          ) : (
            open.map((o) => (
              <OpportunityRow
                key={o.opportunityId}
                opportunity={o}
                actions={state.role === "volunteer" ? <ApplyButton opportunity={o} /> : undefined}
              />
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export function RecommendationsPage() {
  const { dispatch } = useStore()
  const recs = useRecommendations(10)
  return (
    <div className="grid gap-[15px]">
      <PageHeader
        title="Recommended for you"
        subtitle="Open opportunities ranked by how closely they match your skills, availability, location and bio."
      />
      {!recs.ranked && (
        <Notice>
          Add your skills and availability on{" "}
          <button
            type="button"
            className="font-medium underline underline-offset-4"
            onClick={() => dispatch({ type: "go", page: "profile" })}
          >
            My profile
          </button>{" "}
          to get personal matches. Until then, here are the soonest open opportunities.
        </Notice>
      )}
      <Card>
        <CardContent className="-mx-2 grid gap-1">
          {recs.items.length === 0 ? (
            <Empty title="No open opportunities right now">Check back when an NGO posts a new one.</Empty>
          ) : (
            recs.items.map(({ o, score }, i) => (
              <div key={o.opportunityId}>
                {recs.ranked && i === 0 && (
                  <p className="px-4 pt-2 text-xs font-medium uppercase tracking-[0.14em] text-primary">Best match</p>
                )}
                <OpportunityRow
                  opportunity={o}
                  highlight={recs.ranked && i === 0}
                  aside={recs.ranked ? <MatchScore value={score} /> : undefined}
                  actions={<ApplyButton opportunity={o} />}
                />
              </div>
            ))
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Match score is cosine similarity between your profile and the opportunity, from 0 to 1. It is not a percentage.
      </p>
    </div>
  )
}

const STATUSES: ("all" | ApplicationStatus)[] = ["all", "pending", "accepted", "rejected", "expired"]

export function ApplicationsPage() {
  const { state, dispatch } = useStore()
  const { myApps } = useMe()
  const ngoName = useNgoName()
  const [filter, setFilter] = useState<(typeof STATUSES)[number]>("all")
  const shown = myApps
    .filter((a) => filter === "all" || a.status === filter)
    .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt))

  return (
    <div className="grid gap-[15px]">
      <PageHeader title="My applications" subtitle="Every application you sent and where it stands." />
      <Card>
        <CardHeader>
          <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
            <TabsList className="flex-wrap">
              {STATUSES.map((s) => (
                <TabsTrigger key={s} value={s} className="capitalize">
                  {s}
                  <span className="tabular-nums text-muted-foreground">
                    {s === "all" ? myApps.length : myApps.filter((a) => a.status === s).length}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent className="grid gap-2">
          {myApps.length === 0 ? (
            <Empty title="No applications yet">
              <Button variant="link" className="px-0" onClick={() => dispatch({ type: "go", page: "explore" })}>
                Explore opportunities
              </Button>
            </Empty>
          ) : shown.length === 0 ? (
            <Empty title={`No ${filter} applications`} />
          ) : (
            shown.map((a) => {
              const o = state.opportunities.find((x) => x.opportunityId === a.opportunityId)
              return (
                <article key={a.applicationId} className="grid gap-2 rounded-[10px] border p-[15px] md:grid-cols-[1fr_auto]">
                  <div className="grid gap-0.5">
                    <p className="leading-tight font-medium tracking-[-0.005em]">{o?.title ?? "Opportunity removed"}</p>
                    <p className="text-sm leading-snug text-muted-foreground">
                      {o && ngoName(o.ngoId)}
                      {o && `, starts ${formatDateTime(o.startAt)}`}
                    </p>
                    {a.message && <p className="mt-2 text-sm">"{a.message}"</p>}
                    <p className="mt-2 text-xs text-muted-foreground">
                      Applied {formatDate(a.appliedAt)}
                      {a.decidedAt && `, decided ${formatDate(a.decidedAt)}`}
                      {a.status === "expired" && ", the NGO did not answer in time"}
                    </p>
                  </div>
                  <div>
                    <StatusBadge status={a.status} />
                  </div>
                </article>
              )
            })
          )}
        </CardContent>
      </Card>
    </div>
  )
}

const LIMITS = { fullName: 100, location: 60, bio: 1000, skill: 40, skills: 30 }

export function ProfilePage() {
  const { state, dispatch } = useStore()
  const { profile } = useMe()
  const [form, setForm] = useState<Profile>(
    profile ?? { volunteerId: state.volunteerId, fullName: "", skills: [], location: "", availability: [], bio: "" },
  )
  const [error, setError] = useState("")

  function toggle(a: Availability, on: boolean) {
    setForm((f) => ({ ...f, availability: on ? [...f.availability, a] : f.availability.filter((x) => x !== a) }))
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    const skills = form.skills
    if (!form.fullName.trim()) return setError("Full name is required.")
    if (skills.length > LIMITS.skills) return setError(`Up to ${LIMITS.skills} skills.`)
    if (skills.some((s) => s.length > LIMITS.skill)) return setError(`Each skill can be up to ${LIMITS.skill} characters.`)
    setError("")
    dispatch({ type: "saveProfile", profile: { ...form, fullName: form.fullName.trim(), skills } })
    toast.success(profile ? "Profile updated" : "Profile created", {
      description: "Your recommendations now use these details.",
    })
  }

  return (
    <div className="grid gap-[15px]">
      <PageHeader
        title="My profile"
        subtitle="NGOs see this when you apply. Matching uses your skills, availability, location and bio."
      />
      <Card className="max-w-3xl">
        <CardContent>
          <form onSubmit={save} className="grid gap-5">
            <div className="grid gap-5 md:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="p-name">Full name</Label>
                <Input
                  id="p-name"
                  maxLength={LIMITS.fullName}
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="p-location">Location</Label>
                <Input
                  id="p-location"
                  maxLength={LIMITS.location}
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="p-skills">Skills</Label>
              <SkillsInput id="p-skills" value={form.skills} onChange={(skills) => setForm({ ...form, skills })} />
              <p className="text-xs text-muted-foreground">Press comma or Enter after each skill, for example: first aid, arabic.</p>
            </div>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Availability</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                {AVAILABILITY.map((a) => (
                  <label key={a} className="flex items-center gap-2 text-sm capitalize">
                    <Checkbox checked={form.availability.includes(a)} onCheckedChange={(v) => toggle(a, v === true)} />
                    {a}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-2">
              <Label htmlFor="p-bio">About you</Label>
              <Textarea
                id="p-bio"
                rows={4}
                maxLength={LIMITS.bio}
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                {form.bio.length}/{LIMITS.bio} characters
              </p>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div>
              <Button type="submit" size="lg">
                {profile ? "Save changes" : "Create profile"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
