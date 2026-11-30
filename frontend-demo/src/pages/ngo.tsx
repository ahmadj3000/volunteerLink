import { useMemo, useState } from "react"
import {
  ClipboardListIcon,
  CompassIcon,
  HourglassIcon,
  PlusIcon,
  UsersRoundIcon,
} from "lucide-react"
import { toast } from "sonner"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Capacity, Empty, MatchScore, Notice, StatusBadge } from "@/components/bits"
import { OpportunityRow } from "@/components/opportunity"
import { OpportunityFormDialog } from "@/components/opportunity-form"
import { PageHeader } from "@/components/page-header"
import { initials, relative } from "@/lib/format"
import { score } from "@/lib/match"
import type { Application, Opportunity, Profile } from "@/data/types"
import { NOW, useStore } from "@/store"

function useMyNgo() {
  const { state } = useStore()
  const ngo = state.ngos.find((n) => n.ngoId === state.ngoId)
  const opps = state.opportunities.filter((o) => o.ngoId === state.ngoId)
  const ids = new Set(opps.map((o) => o.opportunityId))
  const apps = state.applications.filter((a) => ids.has(a.opportunityId))
  return { ngo, opps, apps }
}

interface Ranked {
  app: Application
  volunteer: Profile
  opportunity: Opportunity
  score: number | null
}

/** Applicants sorted like rank_volunteers(): scored first (highest score first), unscored last. */
function rankApplicants(apps: Application[], volunteers: Profile[], opps: Opportunity[]): Ranked[] {
  return apps
    .map((app) => {
      const volunteer = volunteers.find((v) => v.volunteerId === app.volunteerId)!
      const opportunity = opps.find((o) => o.opportunityId === app.opportunityId)!
      return { app, volunteer, opportunity, score: volunteer ? score(volunteer, opportunity) : null }
    })
    .filter((r) => r.volunteer && r.opportunity)
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
}

function Registration() {
  const { dispatch } = useStore()
  const [f, setF] = useState({ name: "", description: "", location: "", contactEmail: "" })
  return (
    <div className="grid gap-[15px]">
      <PageHeader title="Register your NGO" subtitle="An admin reviews every registration before you can post opportunities." />
      <Card className="max-w-2xl">
        <CardContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              dispatch({ type: "registerNgo", ngo: f })
              toast.success("Registration sent", { description: "You can post once an admin approves it." })
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="n-name">Organisation name</Label>
                <Input id="n-name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="n-loc">Location</Label>
                <Input id="n-loc" required maxLength={80} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="n-email">Contact email</Label>
              <Input
                id="n-email"
                type="email"
                required
                value={f.contactEmail}
                onChange={(e) => setF({ ...f, contactEmail: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">Application emails go to this address.</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="n-desc">What your NGO does</Label>
              <Textarea
                id="n-desc"
                rows={4}
                required
                maxLength={1000}
                value={f.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
              />
            </div>
            <div>
              <Button type="submit" size="lg">
                Submit for approval
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

export function CloseOpportunity({ o }: { o: Opportunity }) {
  const { dispatch } = useStore()
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>Close</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Close this opportunity?</DialogTitle>
          <DialogDescription>
            "{o.title}" stops taking applications and leaves volunteers' recommendations. This cannot be reopened.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Keep open</DialogClose>
          <DialogClose
            render={<Button variant="destructive" />}
            onClick={() => {
              dispatch({ type: "closeOpportunity", opportunityId: o.opportunityId })
              toast.success("Opportunity closed")
            }}
          >
            Close opportunity
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function NgoDashboard() {
  const { state, dispatch } = useStore()
  const { ngo, opps, apps } = useMyNgo()
  const ranked = useMemo(
    () => rankApplicants(apps.filter((a) => a.status === "pending"), state.volunteers, opps).slice(0, 4),
    [apps, state.volunteers, opps],
  )

  if (!ngo) return <Registration />

  if (ngo.status !== "approved") {
    return (
      <div className="grid gap-[15px]">
        <PageHeader title={ngo.name} subtitle={`${ngo.location}, ${ngo.contactEmail}`} />
        {ngo.status === "pending" ? (
          <Notice>Your registration is waiting for an admin. You can post opportunities once it is approved.</Notice>
        ) : (
          <Notice>Your registration was not approved. Contact the VolunteerLink team if you think this is a mistake.</Notice>
        )}
      </div>
    )
  }

  const open = opps.filter((o) => o.status === "open")
  const pending = apps.filter((a) => a.status === "pending").length
  const sorted = [...opps].sort((a, b) =>
    a.status === b.status ? a.startAt.localeCompare(b.startAt) : a.status === "open" ? -1 : 1,
  )

  return (
    <div className="grid gap-[15px]">
      <PageHeader
        title="Dashboard"
        subtitle={`Welcome back, ${ngo.name}. Here is what needs your attention.`}
        action={
          <OpportunityFormDialog
            trigger={
              <Button size="lg" className="bg-card text-foreground hover:bg-card/90">
                <PlusIcon aria-hidden />
                Post opportunity
              </Button>
            }
          />
        }
        stats={[
          { label: "Open opportunities", value: open.length, note: `${opps.length - open.length} closed`, icon: CompassIcon },
          { label: "Applications", value: apps.length, note: `${pending} pending`, icon: ClipboardListIcon },
          { label: "Pending review", value: pending, note: "Expire after 48 h with no answer", icon: HourglassIcon },
          {
            label: "Places filled",
            value: `${open.reduce((n, o) => n + o.acceptedCount, 0)}/${open.reduce((n, o) => n + o.capacity, 0)}`,
            note: "Across open opportunities",
            icon: UsersRoundIcon,
          },
        ]}
      />

      <div className="grid gap-[15px] xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">My opportunities</CardTitle>
          </CardHeader>
          <CardContent className="-mx-2 grid gap-1">
            {sorted.length === 0 ? (
              <Empty title="Nothing posted yet">Use Post opportunity to add your first one.</Empty>
            ) : (
              sorted.map((o) => {
                const forOpp = apps.filter((a) => a.opportunityId === o.opportunityId)
                return (
                  <OpportunityRow
                    key={o.opportunityId}
                    opportunity={o}
                    showStatus
                    aside={
                      <span className="text-sm text-muted-foreground">
                        {forOpp.length} applicant{forOpp.length === 1 ? "" : "s"}
                      </span>
                    }
                    actions={
                      o.status === "open" ? (
                        <>
                          <Button
                            variant="secondary"
                            onClick={() => dispatch({ type: "go", page: "applicants", focusOpportunityId: o.opportunityId })}
                          >
                            Review
                          </Button>
                          <OpportunityFormDialog existing={o} trigger={<Button variant="outline">Edit</Button>} />
                          <CloseOpportunity o={o} />
                        </>
                      ) : undefined
                    }
                  />
                )
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Best-matched applicants</CardTitle>
            <CardDescription>Pending applicants, ranked by match score.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {ranked.length === 0 ? (
              <Empty title="No pending applicants" />
            ) : (
              ranked.map((r) => (
                <div key={r.app.applicationId} className="grid gap-3 rounded-[10px] border bg-background/50 p-[15px]">
                  <div className="flex items-center gap-3">
                    <Avatar>
                      <AvatarFallback className="bg-secondary text-secondary-foreground">
                        {initials(r.volunteer.fullName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="grid min-w-0 gap-0.5">
                      <p className="truncate leading-tight font-medium tracking-[-0.005em]">{r.volunteer.fullName}</p>
                      <p className="truncate text-sm text-muted-foreground">{r.opportunity.title}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <MatchScore value={r.score} />
                    <Button
                      variant="link"
                      size="sm"
                      className="px-0"
                      onClick={() => dispatch({ type: "go", page: "applicants", focusOpportunityId: r.opportunity.opportunityId })}
                    >
                      Review
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

export function ApplicantsPage() {
  const { state, dispatch } = useStore()
  const { opps, apps } = useMyNgo()
  const openOpps = opps.filter((o) => o.status === "open")
  const selectedId =
    openOpps.find((o) => o.opportunityId === state.focusOpportunityId)?.opportunityId ?? openOpps[0]?.opportunityId
  const opp = openOpps.find((o) => o.opportunityId === selectedId)
  const list = opp
    ? rankApplicants(apps.filter((a) => a.opportunityId === opp.opportunityId), state.volunteers, opps)
    : []
  const full = opp ? opp.acceptedCount >= opp.capacity : false

  function decide(r: Ranked, decision: "accepted" | "rejected") {
    dispatch({ type: "decide", applicationId: r.app.applicationId, decision })
    toast.success(decision === "accepted" ? "Applicant accepted" : "Applicant rejected", {
      description: `${r.volunteer.fullName} gets an email with the decision.`,
    })
  }

  return (
    <div className="grid gap-[15px]">
      <PageHeader title="Review applicants" subtitle="Accept or reject applicants. Accepting stops once the opportunity is full." />
      {openOpps.length === 0 ? (
        <Empty title="No open opportunities">Post one from the dashboard to start receiving applicants.</Empty>
      ) : (
        <Card>
          <CardHeader className="gap-3">
            <div className="grid gap-2 sm:max-w-md">
              <Label htmlFor="pick-opp">Opportunity</Label>
              <Select
                value={selectedId}
                onValueChange={(v) => dispatch({ type: "go", page: "applicants", focusOpportunityId: v as string })}
              >
                <SelectTrigger id="pick-opp" className="w-full">
                  <SelectValue>{(v: string) => openOpps.find((o) => o.opportunityId === v)?.title}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {openOpps.map((o) => (
                    <SelectItem key={o.opportunityId} value={o.opportunityId}>
                      {o.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {opp && (
              <CardAction className="self-end">
                <Capacity accepted={opp.acceptedCount} capacity={opp.capacity} />
              </CardAction>
            )}
          </CardHeader>
          <CardContent className="grid gap-2">
            {list.length === 0 ? (
              <Empty title="No applicants yet" />
            ) : (
              list.map((r) => (
                <article key={r.app.applicationId} className="grid gap-3 rounded-[10px] border p-[15px] md:grid-cols-[1fr_auto]">
                  <div className="flex gap-3">
                    <Avatar className="size-10">
                      <AvatarFallback className="bg-secondary text-secondary-foreground">
                        {initials(r.volunteer.fullName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="grid gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="leading-tight font-medium tracking-[-0.005em]">{r.volunteer.fullName}</p>
                        <MatchScore value={r.score} />
                        <StatusBadge status={r.app.status} />
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {r.volunteer.location}, available {r.volunteer.availability.join(", ")}
                      </p>
                      <p className="mt-2 text-sm">Skills: {r.volunteer.skills.join(", ")}</p>
                      {r.app.message && <p className="mt-1 text-sm text-muted-foreground">"{r.app.message}"</p>}
                      <p className="mt-2 text-xs text-muted-foreground">Applied {relative(r.app.appliedAt, NOW)}</p>
                    </div>
                  </div>
                  {r.app.status === "pending" && (
                    <div className="flex items-start gap-2 md:justify-end">
                      <Button disabled={full} title={full ? "This opportunity is full" : undefined} onClick={() => decide(r, "accepted")}>
                        Accept
                      </Button>
                      <Button variant="outline" onClick={() => decide(r, "rejected")}>
                        Reject
                      </Button>
                    </div>
                  )}
                </article>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
