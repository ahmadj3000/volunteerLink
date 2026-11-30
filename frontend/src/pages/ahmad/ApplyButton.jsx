import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { volunteerApi } from '../../lib/volunteer-api'
import { Icon } from '../../ui'

export default function ApplyButton({ opportunity }) {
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
    } catch (error) {
      setError(error.message)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  if (submitted) {
    return (
      <div role="status" style={{ width: '100%' }}>
        Application sent. <Link to="/applications">Track it in My applications</Link>
      </div>
    )
  }

  if (!expanded) {
    return (
      <button type="button" className="small" onClick={() => setExpanded(true)}>
        Apply <Icon name="arrow" size={14} />
      </button>
    )
  }

  return (
    <form className="form" onSubmit={apply} style={{ width: '100%', gap: 10 }}>
      <label>
        Message to the NGO (optional)
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          maxLength={500}
          rows={3}
          disabled={busy}
          placeholder="Why you're a good fit, when you can arrive…"
          style={{ minHeight: 80 }}
        />
        <span className="hint">{message.length}/500 characters</span>
      </label>

      {error && (
        <p role="alert">
          {error}
          {error.toLowerCase().includes('profile') && (
            <> <Link to="/profile">Create your profile</Link></>
          )}
        </p>
      )}

      <div className="form-actions">
      <button type="submit" className="small" disabled={busy}>
        {busy ? 'Submitting…' : 'Submit application'}
      </button>

      <button
        type="button"
        className="ghost small"
        disabled={busy}
        onClick={() => {
          setExpanded(false)
          setError('')
        }}
      >
        Cancel
      </button>
      </div>
    </form>
  )
}