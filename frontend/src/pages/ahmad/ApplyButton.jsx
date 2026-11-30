import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckIcon } from 'lucide-react'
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
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Notice } from '@/components/bits'
import { volunteerApi } from '../../lib/volunteer-api'

export default function ApplyButton({ opportunity, size }) {
  const [expanded, setExpanded] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)

  async function apply(event) {
    event.preventDefault()
    if (submitting.current || submitted) return

    submitting.current = true
    setBusy(true)
    setError('')

    try {
      await volunteerApi('/applications', {
        method: 'POST',
        body: JSON.stringify({
          opportunityId: opportunity.opportunityId,
          message: message.trim(),
        }),
      })
      setSubmitted(true)
      setMessage('')
      setExpanded(false)
      toast.success('Application submitted', { description: 'The NGO will review it.' })
    } catch (error) {
      setError(error.message)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  if (submitted) {
    return (
      <Button variant="secondary" size={size} nativeButton={false} render={<Link to="/applications" />}>
        <CheckIcon aria-hidden />
        Applied
      </Button>
    )
  }

  return (
    <Dialog
      open={expanded}
      onOpenChange={(open) => {
        if (busy) return
        setExpanded(open)
        if (!open) setError('')
      }}
    >
      <DialogTrigger render={<Button size={size} />}>Apply</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Apply to {opportunity.title}</DialogTitle>
          <DialogDescription>The NGO sees your profile and this message.</DialogDescription>
        </DialogHeader>

        <form id={`apply-${opportunity.opportunityId}`} onSubmit={apply} className="grid gap-2">
          <Label htmlFor={`apply-message-${opportunity.opportunityId}`}>Message to the NGO (optional)</Label>
          <Textarea
            id={`apply-message-${opportunity.opportunityId}`}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            maxLength={500}
            rows={4}
            disabled={busy}
          />
          <p className="text-xs text-muted-foreground">{message.length}/500 characters</p>
          {error && (
            <Notice tone="error">
              {error}
              {error.toLowerCase().includes('profile') && (
                <>
                  {' '}
                  <Link to="/profile" className="font-medium underline underline-offset-4">
                    Create your profile
                  </Link>
                </>
              )}
            </Notice>
          )}
        </form>

        <DialogFooter>
          <Button type="submit" form={`apply-${opportunity.opportunityId}`} disabled={busy}>
            {busy ? 'Submitting…' : 'Submit application'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
