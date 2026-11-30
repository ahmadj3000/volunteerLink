import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Loading, Notice } from '@/components/bits'
import { PageHeader } from '@/components/page-header'
import { SkillsInput } from '@/components/skills-input'
import { volunteerApi } from '../../lib/volunteer-api'

// Mirrors the backend validator (backend/volunteer/profiles.py).
// The backend stays the authority: these limits only give early feedback.
const AVAILABILITY = [
  ['weekdays', 'Weekdays'],
  ['weekends', 'Weekends'],
  ['evenings', 'Evenings'],
  ['emergency', 'Emergency call-outs'],
]
const LIMITS = { fullName: 100, location: 60, bio: 1000, skill: 40, skills: 30 }
const EMPTY = { fullName: '', location: '', skills: [], bio: '', availability: [] }

function toForm(profile) {
  return {
    fullName: profile.fullName ?? '',
    location: profile.location ?? '',
    skills: Array.isArray(profile.skills) ? profile.skills : [],
    bio: profile.bio ?? '',
    availability: Array.isArray(profile.availability) ? profile.availability : [],
  }
}

function parseSkills(text) {
  const seen = new Set()
  return text
    .split(',')
    .map((s) => s.trim().replace(/\s+/g, ' ').toLowerCase())
    .filter((s) => s && !seen.has(s) && seen.add(s))
}

function validate(form) {
  if (!form.fullName.trim()) return 'Please enter your full name.'
  if (form.fullName.trim().length > LIMITS.fullName) return `Name must be at most ${LIMITS.fullName} characters.`
  if (form.location.trim().length > LIMITS.location) return `Location must be at most ${LIMITS.location} characters.`
  if (form.bio.trim().length > LIMITS.bio) return `About you must be at most ${LIMITS.bio} characters.`
  const skills = parseSkills(form.skills.join(','))
  if (skills.length > LIMITS.skills) return `You can list at most ${LIMITS.skills} skills.`
  if (skills.some((s) => s.length > LIMITS.skill)) return `Each skill must be at most ${LIMITS.skill} characters.`
  return ''
}

function toBody(form) {
  // Optional fields left empty are omitted, so the backend removes them.
  const body = { fullName: form.fullName.trim() }
  if (form.location.trim()) body.location = form.location.trim()
  if (form.bio.trim()) body.bio = form.bio.trim()
  const skills = parseSkills(form.skills.join(','))
  if (skills.length) body.skills = skills
  if (form.availability.length) body.availability = form.availability
  return body
}

export default function Profile() {
  const [form, setForm] = useState(EMPTY)
  const [exists, setExists] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const savingRef = useRef(false)

  useEffect(() => {
    let active = true
    volunteerApi('/me/profile')
      .then((profile) => {
        if (!active) return
        setForm(toForm(profile))
        setExists(true)
      })
      .catch((err) => {
        if (!active) return
        if (err.status === 404) setExists(false) // first visit: empty form
        else setError(err.message)
      })
      .finally(() => active && setLoading(false))
    return () => { active = false }
  }, [])

  function change(event) {
    const { name, value } = event.target
    setForm((f) => ({ ...f, [name]: value }))
    setSaved(false)
  }

  function changeSkills(skills) {
    setForm((f) => ({ ...f, skills }))
    setSaved(false)
  }

  function toggleAvailability(value) {
    setForm((f) => ({
      ...f,
      availability: f.availability.includes(value)
        ? f.availability.filter((v) => v !== value)
        : [...f.availability, value],
    }))
    setSaved(false)
  }

  async function save(event) {
    event.preventDefault()
    if (savingRef.current) return
    const problem = validate(form)
    if (problem) {
      setError(problem)
      return
    }
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const profile = await volunteerApi('/me/profile', {
        method: 'PUT',
        body: JSON.stringify(toBody(form)),
      })
      setForm(toForm(profile))
      setExists(true)
      setSaved(true)
    } catch (err) {
      setError(err.message)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const header = (
    <PageHeader
      title={exists ? 'My profile' : 'Create your profile'}
      subtitle={`NGOs see this when you apply, and your skills drive your recommendations.${
        exists ? '' : ' You need a profile before you can apply.'
      }`}
    />
  )

  if (loading) {
    return (
      <>
        {header}
        <Loading variant="form">Loading your profile…</Loading>
      </>
    )
  }

  return (
    <>
      {header}
      <Card className="max-w-3xl">
        <CardContent>
          <form onSubmit={save} className="grid gap-5" noValidate>
            <div className="grid gap-5 md:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="p-name">Full name *</Label>
                <Input id="p-name" name="fullName" value={form.fullName} onChange={change}
                  maxLength={LIMITS.fullName} required autoComplete="name" disabled={saving} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="p-location">Location</Label>
                <Input id="p-location" name="location" value={form.location} onChange={change}
                  maxLength={LIMITS.location} placeholder="e.g. Hamra, Beirut" disabled={saving} />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="p-skills">Skills</Label>
              <SkillsInput id="p-skills" value={form.skills} onChange={changeSkills} lowercase
                maxItems={LIMITS.skills} maxLength={LIMITS.skill} disabled={saving}
                placeholder="e.g. first aid, then a comma" />
              <p className="text-xs text-muted-foreground">Press comma or Enter after each skill.</p>
            </div>

            <fieldset className="grid gap-2" disabled={saving}>
              <legend className="mb-1 text-sm font-medium">Availability</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                {AVAILABILITY.map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={form.availability.includes(value)}
                      onCheckedChange={() => toggleAvailability(value)} disabled={saving} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="grid gap-2">
              <Label htmlFor="p-bio">About you</Label>
              <Textarea id="p-bio" name="bio" value={form.bio} onChange={change}
                maxLength={LIMITS.bio} rows={4} disabled={saving}
                placeholder="Experience, languages, anything an NGO should know" />
              <p className="text-xs text-muted-foreground">{form.bio.length}/{LIMITS.bio} characters</p>
            </div>

            {error && <Notice tone="error">{error}</Notice>}
            {saved && (
              <Notice tone="success">
                Profile saved.{' '}
                <Link to="/explore" className="font-medium underline underline-offset-4">Explore opportunities</Link>
              </Notice>
            )}

            <div>
              <Button type="submit" size="lg" disabled={saving}>
                {saving ? 'Saving…' : exists ? 'Save changes' : 'Create profile'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </>
  )
}
