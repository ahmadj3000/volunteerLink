import { useState } from 'react'
import { startOfDay } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Notice } from '@/components/bits'
import { DateTimePicker } from '@/components/date-time-picker'
import { SkillsInput } from '@/components/skills-input'
import { ngoApi } from '../../lib/ngo-api'

const initialForm = {
  title: '',
  description: '',
  location: '',
  skills: [],
  startAt: '',
  endAt: '',
  capacity: '10',
  isCrisis: false,
}

function localDate(value) {
  const date = new Date(value)
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return shifted.toISOString().slice(0, 16)
}

function formFor(opportunity) {
  return opportunity ? {
    title: opportunity.title,
    description: opportunity.description,
    location: opportunity.location,
    skills: opportunity.skills || [],
    startAt: localDate(opportunity.startAt),
    endAt: localDate(opportunity.endAt),
    capacity: String(opportunity.capacity),
    isCrisis: Boolean(opportunity.isCrisis),
  } : initialForm
}

/**
 * Post (no `opportunity`) or edit (with `opportunity`) in a dialog opened by `trigger`.
 * Calls onSaved(opportunity) with the API's saved copy.
 */
export default function PostOpportunity({ opportunity = null, onSaved, trigger }) {
  const editing = Boolean(opportunity)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(() => formFor(opportunity))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function change(event) {
    const { name, value } = event.target
    setForm((previous) => ({ ...previous, [name]: value }))
  }

  async function submit(event) {
    event.preventDefault()
    setError('')

    const start = new Date(form.startAt)
    const end = new Date(form.endAt)

    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) ||
      start <= new Date() ||
      end <= start
    ) {
      setError('Choose a future start time and an end time after it.')
      return
    }

    const skills = form.skills.map((skill) => skill.trim()).filter(Boolean)
    if (skills.length > 30 || skills.some((skill) => skill.length > 80)) {
      setError('Enter up to 30 skills, each at most 80 characters.')
      return
    }

    setBusy(true)
    try {
      const endpoint = editing
        ? `/ngo/opportunities/${encodeURIComponent(opportunity.opportunityId)}`
        : '/ngo/opportunities'
      const data = await ngoApi(endpoint, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim(),
          location: form.location.trim(),
          skills,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
          capacity: Number(form.capacity),
          isCrisis: form.isCrisis,
          ...(editing ? { expectedUpdatedAt: opportunity.updatedAt } : {}),
        }),
      })
      onSaved?.(data.opportunity)
      setOpen(false)
      if (!editing) setForm(initialForm)
      toast.success(editing ? `Updated: ${data.opportunity.title}` : `Posted: ${data.opportunity.title}`)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        if (next) {
          setForm(formFor(opportunity))
          setError('')
        }
        setOpen(next)
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit opportunity' : 'Post an opportunity'}</DialogTitle>
          <DialogDescription>Dates use your device’s local time and are stored in UTC.</DialogDescription>
        </DialogHeader>

        <form id="opportunity-form" onSubmit={submit}>
          <fieldset disabled={busy} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="o-title">Title</Label>
              <Input id="o-title" name="title" value={form.title} onChange={change}
                minLength={2} maxLength={160} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="o-description">Description</Label>
              <Textarea id="o-description" name="description" value={form.description} onChange={change}
                minLength={10} maxLength={4000} rows={4} required />
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
              <div className="grid gap-2">
                <Label htmlFor="o-location">Location in Lebanon</Label>
                <Input id="o-location" name="location" value={form.location} onChange={change}
                  minLength={2} maxLength={160} required />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="o-capacity">Volunteer capacity</Label>
                <Input id="o-capacity" type="number" name="capacity" min={1} max={10000} step={1}
                  value={form.capacity} onChange={change} required />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="o-start">Start</Label>
              <DateTimePicker
                id="o-start"
                value={form.startAt}
                disabled={busy}
                minDate={startOfDay(new Date())}
                onChange={(startAt) => setForm((f) => ({
                  ...f,
                  startAt,
                  // Keep the end on or after the start by moving it along when needed.
                  endAt: f.endAt && f.endAt < startAt ? startAt : f.endAt,
                }))}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="o-end">End</Label>
              <DateTimePicker
                id="o-end"
                value={form.endAt}
                disabled={busy}
                defaultTime="17:00"
                minDate={startOfDay(form.startAt ? new Date(form.startAt) : new Date())}
                onChange={(endAt) => setForm((f) => ({ ...f, endAt }))}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="o-skills">Required skills</Label>
              <SkillsInput id="o-skills" value={form.skills} maxLength={80} disabled={busy}
                onChange={(skills) => setForm((f) => ({ ...f, skills }))}
                placeholder="e.g. first aid, then a comma" />
              <p className="text-xs text-muted-foreground">Press comma or Enter after each skill.</p>
            </div>
            <label className="flex items-center justify-between gap-4 rounded-[10px] border p-3">
              <span>
                <span className="block text-sm font-medium">Urgent crisis-response opportunity</span>
                <span className="text-xs text-muted-foreground">Shows a crisis label to volunteers.</span>
              </span>
              <Switch checked={form.isCrisis} onCheckedChange={(isCrisis) => setForm((f) => ({ ...f, isCrisis }))} />
            </label>
            {error && <Notice tone="error">{error}</Notice>}
          </fieldset>
        </form>

        <DialogFooter>
          <Button type="submit" form="opportunity-form" disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Post opportunity'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
