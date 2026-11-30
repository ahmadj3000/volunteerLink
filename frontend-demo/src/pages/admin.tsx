import { useState } from "react"
import { BadgeCheckIcon, BadgeXIcon, Building2Icon, HourglassIcon, RefreshCwIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Empty, StatusBadge } from "@/components/bits"
import { PageHeader } from "@/components/page-header"
import { formatDate } from "@/lib/format"
import type { NgoStatus } from "@/data/types"
import { useStore } from "@/store"

/** POST /admin/opportunities/resync: copies every opportunity into the matching index. */
function ResyncCard() {
  const { state } = useStore()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ scanned: number; synced: number; failed: number } | null>(null)

  async function run() {
    setBusy(true)
    await new Promise((r) => setTimeout(r, 900))
    const n = state.opportunities.length
    setResult({ scanned: n, synced: n, failed: 0 })
    setBusy(false)
    toast.success("Resync finished", { description: `${n} opportunities copied to the matching index.` })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Matching index</CardTitle>
        <CardDescription>
          Recopies every opportunity to the Volunteer service so recommendations stay current. Safe to run any time.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Button variant="outline" onClick={run} disabled={busy} className="w-fit">
          <RefreshCwIcon className={busy ? "animate-spin" : undefined} aria-hidden />
          {busy ? "Resyncing" : "Resync now"}
        </Button>
        {result && (
          <dl className="grid grid-cols-3 gap-2 text-center">
            {(["scanned", "synced", "failed"] as const).map((k) => (
              <div key={k} className="rounded-[10px] bg-muted p-3">
                <dt className="text-xs capitalize text-muted-foreground">{k}</dt>
                <dd className="text-xl font-semibold tabular-nums">{result[k]}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  )
}

export function ApprovalsPage() {
  const { state, dispatch } = useStore()
  const [filter, setFilter] = useState<NgoStatus | "all">("pending")
  const count = (s: NgoStatus) => state.ngos.filter((n) => n.status === s).length
  const shown = state.ngos
    .filter((n) => filter === "all" || n.status === filter)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))

  return (
    <div className="grid gap-[15px]">
      <PageHeader
        title="NGO approvals"
        subtitle="Approved NGOs can post opportunities. Rejected ones cannot."
        stats={[
          { label: "Waiting", value: count("pending"), note: "Need a decision", icon: HourglassIcon },
          { label: "Approved", value: count("approved"), note: "Can post", icon: BadgeCheckIcon },
          { label: "Rejected", value: count("rejected"), note: "Blocked from posting", icon: BadgeXIcon },
          {
            label: "Open opportunities",
            value: state.opportunities.filter((o) => o.status === "open").length,
            note: "Across all NGOs",
            icon: Building2Icon,
          },
        ]}
      />

      <div className="grid gap-[15px] xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Registrations</CardTitle>
            <CardAction>
              <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
                <TabsList>
                  <TabsTrigger value="pending">Pending</TabsTrigger>
                  <TabsTrigger value="all">All</TabsTrigger>
                </TabsList>
              </Tabs>
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-2">
            {shown.length === 0 ? (
              <Empty title="Nothing waiting">New NGO registrations appear here.</Empty>
            ) : (
              shown.map((n) => (
                <article key={n.ngoId} className="grid gap-3 rounded-[10px] border p-[15px] md:grid-cols-[1fr_auto]">
                  <div className="grid gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="leading-tight font-medium tracking-[-0.005em]">{n.name}</p>
                      <StatusBadge status={n.status} />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {n.location}, {n.contactEmail}
                    </p>
                    <p className="mt-2 text-sm">{n.description}</p>
                    <p className="mt-2 text-xs text-muted-foreground">Submitted {formatDate(n.submittedAt)}</p>
                  </div>
                  {n.status === "pending" && (
                    <div className="flex items-start gap-2 md:justify-end">
                      <Button
                        onClick={() => {
                          dispatch({ type: "decideNgo", ngoId: n.ngoId, status: "approved" })
                          toast.success(`${n.name} approved`)
                        }}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          dispatch({ type: "decideNgo", ngoId: n.ngoId, status: "rejected" })
                          toast.success(`${n.name} rejected`)
                        }}
                      >
                        Reject
                      </Button>
                    </div>
                  )}
                </article>
              ))
            )}
          </CardContent>
        </Card>
        <div>
          <ResyncCard />
        </div>
      </div>
    </div>
  )
}
