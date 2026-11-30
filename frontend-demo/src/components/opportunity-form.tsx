import { useState, type ReactElement } from "react"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { startOfDay } from "date-fns"
import { DateTimePicker } from "@/components/date-time-picker"
import { SkillsInput } from "@/components/skills-input"
import type { Opportunity } from "@/data/types"
import { NOW, useStore } from "@/store"

// datetime-local works in local time; the API stores timezone-aware ISO strings.
const toLocal = (iso: string) => {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
const fromLocal = (v: string) => new Date(v).toISOString()

export function OpportunityFormDialog({ existing, trigger }: { existing?: Opportunity; trigger: ReactElement }) {
  const { state, dispatch } = useStore()
  const [open, setOpen] = useState(false)
  const blank = {
    title: "",
    description: "",
    location: "",
    skills: [] as string[],
    startAt: "",
    endAt: "",
    capacity: "5",
    isCrisis: false,
  }
  const [f, setF] = useState(blank)
  const [error, setError] = useState("")

  function reset() {
    setError("")
    setF(
      existing
        ? {
            title: existing.title,
            description: existing.description,
            location: existing.location,
            skills: existing.skills,
            startAt: toLocal(existing.startAt),
            endAt: toLocal(existing.endAt),
            capacity: String(existing.capacity),
            isCrisis: existing.isCrisis,
          }
        : blank,
    )
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const capacity = Number(f.capacity)
    const skills = f.skills
    if (!f.title.trim() || !f.location.trim() || !f.startAt || !f.endAt) return setError("Fill in every required field.")
    if (new Date(f.endAt) <= new Date(f.startAt)) return setError("The end must be after the start.")
    if (!existing && new Date(f.startAt) <= NOW) return setError("The start must be in the future.")
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) return setError("Capacity must be 1 to 10000.")
    if (existing && capacity < existing.acceptedCount)
      return setError(`${existing.acceptedCount} volunteers are already accepted. Capacity cannot be lower.`)
    if (skills.length > 30) return setError("Up to 30 skills.")

    dispatch({
      type: "saveOpportunity",
      opportunity: {
        opportunityId: existing?.opportunityId ?? `opp-${Date.now()}`,
        ngoId: existing?.ngoId ?? state.ngoId,
        title: f.title.trim(),
        description: f.description.trim(),
        location: f.location.trim(),
        skills,
        startAt: fromLocal(f.startAt),
        endAt: fromLocal(f.endAt),
        capacity,
        acceptedCount: existing?.acceptedCount ?? 0,
        isCrisis: f.isCrisis,
        status: existing?.status ?? "open",
      },
    })
    setOpen(false)
    toast.success(existing ? "Opportunity updated" : "Opportunity posted", {
      description: "Volunteers see the change in Explore and in their recommendations.",
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (v) reset()
        setOpen(v)
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit opportunity" : "Post an opportunity"}</DialogTitle>
          <DialogDescription>Fields marked * are required.</DialogDescription>
        </DialogHeader>
        <form id="opp-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="o-title">Title *</Label>
            <Input id="o-title" maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="o-desc">Description</Label>
            <Textarea
              id="o-desc"
              rows={3}
              maxLength={4000}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="o-loc">Location *</Label>
              <Input id="o-loc" maxLength={160} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="o-cap">Capacity *</Label>
              <Input
                id="o-cap"
                type="number"
                min={1}
                max={10000}
                value={f.capacity}
                onChange={(e) => setF({ ...f, capacity: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="o-start">Starts *</Label>
            <DateTimePicker
              id="o-start"
              value={f.startAt}
              minDate={existing ? undefined : startOfDay(NOW)}
              onChange={(startAt) =>
                // Keep the end on or after the new start date by moving it along when needed.
                setF({ ...f, startAt, endAt: f.endAt && f.endAt < startAt ? startAt : f.endAt })
              }
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="o-end">Ends *</Label>
            <DateTimePicker
              id="o-end"
              value={f.endAt}
              defaultTime="17:00"
              minDate={f.startAt ? startOfDay(new Date(f.startAt)) : startOfDay(NOW)}
              onChange={(endAt) => setF({ ...f, endAt })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="o-skills">Skills</Label>
            <SkillsInput id="o-skills" value={f.skills} onChange={(skills) => setF({ ...f, skills })} />
            <p className="text-xs text-muted-foreground">Press comma or Enter after each skill.</p>
          </div>
          <label className="flex items-center justify-between gap-4 rounded-[10px] border p-3">
            <span>
              <span className="block text-sm font-medium">Urgent crisis response</span>
              <span className="text-xs text-muted-foreground">Shows a crisis label to volunteers.</span>
            </span>
            <Switch checked={f.isCrisis} onCheckedChange={(v) => setF({ ...f, isCrisis: v })} />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button type="submit" form="opp-form">
            {existing ? "Save changes" : "Post opportunity"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
