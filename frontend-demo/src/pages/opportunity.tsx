import type { ReactNode } from "react"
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
} from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { toast } from "sonner"
import { CrisisBadge, Empty, Notice, StatusBadge } from "@/components/bits"
import { ApplyButton, useNgoName } from "@/components/opportunity"
import { OpportunityFormDialog } from "@/components/opportunity-form"
import { PageHeader } from "@/components/page-header"
import { formatDate, initials } from "@/lib/format"
import { availabilityFits, isRecommendable, profileIsEmpty, score, slotOf } from "@/lib/match"
import { cn } from "@/lib/utils"
import type { Opportunity, Profile } from "@/data/types"
import { NOW, useStore } from "@/store"
import { CloseOpportunity } from "@/pages/ngo"

const tz = "Asia/Beirut"
const day = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).format(new Date(iso))
const time = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date(iso))

function duration(o: Opportunity) {
  const hours = (new Date(o.endAt).getTime() - new Date(o.startAt).getTime()) / 3_600_000
  if (hours < 24) return `${Math.round(hours * 10) / 10} hours`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? "" : "s"}`
}

function slotLabel(o: Opportunity) {
  const slot = slotOf(o.startAt)
  return `${slot[0] === "weekends" ? "Weekend" : "Weekday"} ${slot.includes("evenings") ? "evening" : "daytime"}`
}

// "How you match": modelled on LinkedIn's Skills Match insight ("x of y skills match your
// profile", matched vs missing skills with a one-tap add) and its How You Match checklist,
// plus a Workday-style tier so the percentage is never left to interpretation.

function tierOf(percent: number) {
  if (percent >= 70) return { label: "Strong match", tone: "bg-secondary text-secondary-foreground" }
  if (percent >= 55) return { label: "Good match", tone: "bg-secondary text-secondary-foreground" }
  if (percent >= 40) return { label: "Fair match", tone: "bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200" }
  return { label: "Low match", tone: "bg-muted text-muted-foreground" }
}

/** One checklist row: a criterion, whether it is met, and the specifics. */
function Criterion({ met, title, children }: { met: boolean | null; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[auto_1fr] gap-3">
      <span
        className={cn(
          "mt-0.5 grid size-5 place-items-center rounded-full",
          met === null ? "bg-muted text-muted-foreground" : met ? "bg-primary text-primary-foreground" : "bg-destructive/10 text-destructive",
        )}
        aria-label={met === null ? "Not compared" : met ? "Met" : "Not met"}
      >
        {met === false ? <XIcon className="size-3" /> : met ? <CheckIcon className="size-3" /> : <MinusIcon className="size-3" />}
      </span>
      <div className="grid gap-0.5">
        <p className="text-sm leading-tight font-medium">{title}</p>
        <p className="text-sm leading-snug text-muted-foreground">{children}</p>
      </div>
    </li>
  )
}

function HowYouMatch({ o, profile }: { o: Opportunity; profile: Profile }) {
  const { dispatch } = useStore()
  const mine = new Set(profile.skills.map((s) => s.toLowerCase()))
  const matched = o.skills.filter((s) => mine.has(s.toLowerCase()))
  const missing = o.skills.filter((s) => !mine.has(s.toLowerCase()))
  const fits = availabilityFits(profile, o)
  const chosen = profile.availability.filter((a) => a !== "emergency")
  const sameCity = Boolean(profile.location) && o.location.toLowerCase().includes(profile.location.toLowerCase())
  const percent = Math.round(score(profile, o) * 100)
  const tier = tierOf(percent)

  function addSkill(skill: string) {
    dispatch({ type: "saveProfile", profile: { ...profile, skills: [...profile.skills, skill.toLowerCase()] } })
    toast.success(`Added "${skill}" to your profile`, { description: "Your match scores now include it." })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">How you match</CardTitle>
        <CardDescription>Compared with your volunteer profile.</CardDescription>
        <CardAction>
          <Badge className={cn("h-6 px-2.5", tier.tone)}>{tier.label}</Badge>
        </CardAction>
      </CardHeader>

      <CardContent className="grid gap-[15px]">
        <div className="flex items-end gap-3">
          <span className="text-5xl leading-none font-semibold tabular-nums tracking-[-0.04em] text-primary">{percent}%</span>
          <p className="pb-1 text-sm leading-snug text-muted-foreground">
            {o.skills.length > 0 ? (
              <>
                <span className="font-medium text-foreground">
                  {matched.length} of {o.skills.length} skills
                </span>{" "}
                match your profile
              </>
            ) : (
              "This opportunity lists no specific skills."
            )}
          </p>
        </div>

        {o.skills.length > 0 && (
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
                  {missing.map((s) => (
                    <li key={s}>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 rounded-full border-dashed bg-card"
                        aria-label={`Add ${s} to your profile`}
                        onClick={() => addSkill(s)}
                      >
                        <PlusIcon aria-hidden />
                        {s}
                      </Button>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">Have one of these? Add it to your profile in one tap.</p>
              </div>
            )}
          </div>
        )}

        <Separator />

        <ul className="grid gap-3">
          <Criterion met={chosen.length ? fits : null} title="Availability">
            {chosen.length === 0
              ? "You have not chosen days or times."
              : fits
                ? `${slotLabel(o)} fits your ${chosen.join(", ")} availability.`
                : `${slotLabel(o)} is outside your ${chosen.join(", ")} availability, so it ranks lower.`}
          </Criterion>
          <Criterion met={profile.location ? sameCity : null} title="Location">
            {!profile.location
              ? "Add a location to your profile to compare."
              : sameCity
                ? `${o.location}, same as your profile.`
                : `${o.location}. Your profile says ${profile.location}.`}
          </Criterion>
        </ul>

        <Button variant="link" className="h-auto w-fit px-0" onClick={() => dispatch({ type: "go", page: "profile" })}>
          Edit your profile
        </Button>
      </CardContent>
    </Card>
  )
}

function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-muted-foreground [&_svg]:size-4" aria-hidden>
        {icon}
      </span>
      <div className="grid gap-0.5">
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="text-sm leading-snug font-medium">{children}</div>
      </div>
    </div>
  )
}

export function OpportunityPage() {
  const { state, dispatch } = useStore()
  const ngoName = useNgoName()
  const o = state.opportunities.find((x) => x.opportunityId === state.viewOpportunityId)
  const back = (
    <Button variant="secondary" onClick={() => dispatch({ type: "go", page: state.backPage })}>
      <ArrowLeftIcon aria-hidden />
      Back
    </Button>
  )

  if (!o) {
    return (
      <div className="grid gap-[15px]">
        <PageHeader title="Opportunity not found" subtitle="It may have been removed." action={back} />
      </div>
    )
  }

  const ngo = state.ngos.find((n) => n.ngoId === o.ngoId)
  const profile = state.volunteers.find((v) => v.volunteerId === state.volunteerId)
  const isVolunteer = state.role === "volunteer"
  const isOwner = state.role === "ngo" && o.ngoId === state.ngoId
  const myApp = isVolunteer
    ? state.applications.find((a) => a.volunteerId === state.volunteerId && a.opportunityId === o.opportunityId)
    : undefined
  const apps = state.applications.filter((a) => a.opportunityId === o.opportunityId)
  const left = Math.max(0, o.capacity - o.acceptedCount)
  const started = new Date(o.startAt) <= NOW
  const more = state.opportunities
    .filter((x) => x.ngoId === o.ngoId && x.opportunityId !== o.opportunityId && isRecommendable(x, NOW))
    .sort((a, b) => a.startAt.localeCompare(b.startAt))
    .slice(0, 3)

  return (
    <div className="grid gap-[15px]">
      <PageHeader title={o.title} subtitle={`${ngoName(o.ngoId)}, ${o.location}`} action={back} />

      <div className="grid gap-[15px] xl:grid-cols-[1fr_360px] xl:items-start">
        <div className="grid gap-[15px]">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">About this opportunity</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-[15px]">
              {(o.isCrisis || o.status !== "open") && (
                <div className="flex flex-wrap gap-2">
                  {o.isCrisis && <CrisisBadge />}
                  {o.status !== "open" && <StatusBadge status={o.status} />}
                </div>
              )}
              <p className="max-w-[65ch] text-base leading-relaxed whitespace-pre-wrap">{o.description}</p>
              {o.skills.length > 0 && (
                <div className="grid gap-2">
                  <p className="text-sm font-medium">Skills needed</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {o.skills.map((s) => (
                      <li key={s} className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>

          {isVolunteer &&
            (profile && !profileIsEmpty(profile) ? (
              <HowYouMatch o={o} profile={profile} />
            ) : (
              <Notice>
                Add your skills and availability on{" "}
                <button
                  type="button"
                  className="font-medium underline underline-offset-4"
                  onClick={() => dispatch({ type: "go", page: "profile" })}
                >
                  My profile
                </button>{" "}
                to see how you match.
              </Notice>
            ))}

          {more.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">More from {ngoName(o.ngoId)}</CardTitle>
              </CardHeader>
              <CardContent className="-mx-2 grid gap-1">
                {more.map((x) => (
                  <button
                    key={x.opportunityId}
                    type="button"
                    onClick={() => dispatch({ type: "view", opportunityId: x.opportunityId })}
                    className="grid gap-0.5 rounded-[10px] p-[15px] text-left transition-colors hover:bg-muted/50 active:scale-[0.99]"
                  >
                    <span className="leading-tight font-medium tracking-[-0.005em]">{x.title}</span>
                    <span className="text-sm leading-snug text-muted-foreground">
                      {formatDate(x.startAt)}, {x.location}
                    </span>
                  </button>
                ))}
              </CardContent>
            </Card>
          )}
        </div>

        <div className="order-first grid gap-[15px] xl:sticky xl:top-[15px] xl:order-none">
          <Card>
            <CardContent className="grid gap-[15px]">
              <div className="grid gap-0.5">
                <p className="text-2xl leading-tight font-semibold tracking-[-0.02em]">{day(o.startAt)}</p>
                <p className="text-sm text-muted-foreground">
                  {time(o.startAt)} to {day(o.endAt) === day(o.startAt) ? time(o.endAt) : `${day(o.endAt)}, ${time(o.endAt)}`}
                </p>
              </div>
              <div className="grid gap-3">
                <Fact icon={<ClockIcon />} label="Duration">{duration(o)}</Fact>
                <Fact icon={<MapPinIcon />} label="Location">{o.location}</Fact>
                <Fact icon={<UsersRoundIcon />} label="Places">
                  <span className={cn(left === 0 && "text-destructive")}>
                    {left === 0 ? "All places are filled" : `${left} of ${o.capacity} left`}
                  </span>
                </Fact>
                <Fact icon={<CalendarIcon />} label="When">{slotLabel(o)}</Fact>
              </div>

              <Separator />

              {isVolunteer &&
                (myApp ? (
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">Your application</p>
                      <StatusBadge status={myApp.status} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Applied {formatDate(myApp.appliedAt)}
                      {myApp.decidedAt && `, decided ${formatDate(myApp.decidedAt)}`}
                    </p>
                    {myApp.message && <p className="text-sm text-muted-foreground">"{myApp.message}"</p>}
                  </div>
                ) : o.status !== "open" || started ? (
                  <p className="text-sm text-muted-foreground">This opportunity is no longer taking applications.</p>
                ) : (
                  <div className="grid gap-2 [&_button]:w-full">
                    <ApplyButton opportunity={o} />
                    {left === 0 && (
                      <p className="text-xs text-muted-foreground">
                        All places are filled. You can still apply; the NGO decides if a place opens up.
                      </p>
                    )}
                  </div>
                ))}

              {isOwner && (
                <div className="grid gap-[15px]">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {(["pending", "accepted", "rejected"] as const).map((s) => (
                      <div key={s} className="rounded-[10px] bg-muted p-2.5">
                        <p className="text-lg leading-none font-semibold tabular-nums">
                          {apps.filter((a) => a.status === s).length}
                        </p>
                        <p className="mt-1 text-xs capitalize text-muted-foreground">{s}</p>
                      </div>
                    ))}
                  </div>
                  {o.status === "open" ? (
                    <div className="grid gap-2">
                      <Button
                        onClick={() => dispatch({ type: "go", page: "applicants", focusOpportunityId: o.opportunityId })}
                      >
                        Review applicants
                      </Button>
                      <div className="grid grid-cols-2 gap-2 [&_button]:w-full">
                        <OpportunityFormDialog existing={o} trigger={<Button variant="outline">Edit</Button>} />
                        <CloseOpportunity o={o} />
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Closed. It no longer appears to volunteers.</p>
                  )}
                </div>
              )}

              {!isVolunteer && !isOwner && (
                <p className="text-sm text-muted-foreground">
                  {o.status === "open" ? "Open to volunteers." : "No longer taking applications."}
                </p>
              )}
            </CardContent>
          </Card>

          {ngo ? (
            <Card>
              <CardContent className="grid gap-3">
                <div className="flex items-center gap-3">
                  <Avatar className="size-10 rounded-[10px]">
                    <AvatarFallback className="rounded-[10px] bg-secondary text-secondary-foreground">
                      {initials(ngo.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid gap-0.5">
                    <p className="leading-tight font-medium tracking-[-0.005em]">{ngo.name}</p>
                    <p className="text-sm leading-snug text-muted-foreground">{ngo.location}</p>
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">{ngo.description}</p>
              </CardContent>
            </Card>
          ) : (
            <Empty title="NGO details unavailable" />
          )}

        </div>
      </div>
    </div>
  )
}
