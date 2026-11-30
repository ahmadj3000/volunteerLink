import { useState, type ReactNode } from "react"
import { CalendarIcon, CheckIcon, MapPinIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Capacity, CrisisBadge, Meta, StatusBadge } from "@/components/bits"
import { formatDateTime } from "@/lib/format"
import { profileIsEmpty } from "@/lib/match"
import type { Opportunity } from "@/data/types"
import { useStore } from "@/store"

export function useNgoName() {
  const { state } = useStore()
  return (ngoId: string) => state.ngos.find((n) => n.ngoId === ngoId)?.name ?? "Unknown NGO"
}

export function ApplyButton({ opportunity, size }: { opportunity: Opportunity; size?: "sm" }) {
  const { state, dispatch } = useStore()
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState("")
  const applied = state.applications.some(
    (a) => a.volunteerId === state.volunteerId && a.opportunityId === opportunity.opportunityId,
  )
  const profile = state.volunteers.find((v) => v.volunteerId === state.volunteerId)

  if (applied) {
    return (
      <Button variant="secondary" size={size} disabled>
        <CheckIcon aria-hidden />
        Applied
      </Button>
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size={size} />}>Apply</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Apply to {opportunity.title}</DialogTitle>
          <DialogDescription>
            The NGO sees your profile and this message. You get an email when they decide.
          </DialogDescription>
        </DialogHeader>

        {profileIsEmpty(profile) ? (
          <p className="rounded-lg bg-muted px-3 py-2 text-sm">
            Create your profile before applying.{" "}
            <button
              type="button"
              className="font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => {
                setOpen(false)
                dispatch({ type: "go", page: "profile" })
              }}
            >
              Go to My profile
            </button>
          </p>
        ) : (
          <div className="grid gap-2">
            <Label htmlFor="apply-message">Message to the NGO (optional)</Label>
            <Textarea
              id="apply-message"
              value={message}
              maxLength={500}
              rows={4}
              onChange={(e) => setMessage(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{message.length}/500 characters</p>
          </div>
        )}

        <DialogFooter>
          <Button
            disabled={profileIsEmpty(profile)}
            onClick={() => {
              dispatch({ type: "apply", opportunityId: opportunity.opportunityId, message: message.trim() })
              setOpen(false)
              setMessage("")
              toast.success("Application sent", { description: "Track it under My applications." })
            }}
          >
            Send application
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** One opportunity as a list row, like the reference's scholarship rows. */
export function OpportunityRow({
  opportunity: o,
  actions,
  aside,
  showStatus,
  highlight,
}: {
  opportunity: Opportunity
  actions?: ReactNode
  aside?: ReactNode
  showStatus?: boolean
  highlight?: boolean
}) {
  const ngoName = useNgoName()
  const { dispatch } = useStore()
  return (
    <article
      className={
        "grid gap-3 rounded-[10px] p-[15px] transition-colors md:grid-cols-[1fr_auto] md:items-center " +
        (highlight ? "bg-muted/70" : "hover:bg-muted/40")
      }
    >
      <div className="grid gap-3">
        <div className="grid gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="leading-tight font-medium tracking-[-0.005em]">
              <button
                type="button"
                onClick={() => dispatch({ type: "view", opportunityId: o.opportunityId })}
                className="text-left underline-offset-4 hover:text-primary hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {o.title}
              </button>
            </h3>
            {o.isCrisis && <CrisisBadge />}
            {showStatus && <StatusBadge status={o.status} />}
          </div>
          {!showStatus && <p className="text-sm leading-snug text-muted-foreground">{ngoName(o.ngoId)}</p>}
        </div>
        <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <Meta icon={<MapPinIcon aria-hidden />}>{o.location}</Meta>
          <Meta icon={<CalendarIcon aria-hidden />}>{formatDateTime(o.startAt)}</Meta>
          <Capacity accepted={o.acceptedCount} capacity={o.capacity} />
          {aside}
        </div>
        {o.skills.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Skills">
            {o.skills.map((s) => (
              <li key={s} className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">
                {s}
              </li>
            ))}
          </ul>
        )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2 md:justify-end">{actions}</div>}
    </article>
  )
}
