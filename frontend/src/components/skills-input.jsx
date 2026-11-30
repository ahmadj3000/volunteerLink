import { useState } from 'react'
import { XIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

/**
 * Free-text skills field. A comma or Enter turns the typed text into a pill.
 * `lowercase` matches the volunteer profile rules (lowercase, single spaces);
 * without it the text is only trimmed, like the NGO form always did.
 * Too-long or extra skills are refused with a message, never cut silently.
 */
export function SkillsInput({
  id,
  value,
  onChange,
  maxItems = 30,
  maxLength = 40,
  lowercase = false,
  disabled = false,
  placeholder = 'Type a skill, then a comma',
}) {
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState('')
  const full = value.length >= maxItems

  function normalise(raw) {
    const trimmed = raw.trim()
    return lowercase ? trimmed.replace(/\s+/g, ' ').toLowerCase() : trimmed
  }

  // Returns the parts that could not be added, so they stay visible for editing.
  function add(parts) {
    const next = [...value]
    const rejected = []
    let message = ''
    for (const raw of parts) {
      const s = normalise(raw)
      if (!s || next.includes(s)) continue
      if (s.length > maxLength) {
        message = `Each skill can be up to ${maxLength} characters.`
        rejected.push(raw.trim())
      } else if (next.length >= maxItems) {
        message = `Up to ${maxItems} skills.`
        rejected.push(raw.trim())
      } else {
        next.push(s)
      }
    }
    setProblem(message)
    if (next.length !== value.length) onChange(next)
    return rejected
  }

  function commit(text, keepLast) {
    const parts = text.split(',')
    const last = keepLast ? parts.pop() ?? '' : ''
    const rejected = add(parts)
    // A refused skill goes back into the field so it can be shortened, not lost.
    setDraft(rejected[0] ?? last)
  }

  return (
    <div className="grid gap-1.5">
      <div
        className={cn(
          'flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-lg border border-input bg-transparent px-2 py-1.5 text-sm transition-colors',
          'focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30',
          disabled && 'pointer-events-none opacity-50',
        )}
        onClick={(e) => e.currentTarget.querySelector('input')?.focus()}
      >
        {value.map((skill) => (
          <Badge key={skill} variant="secondary" className="h-6 gap-1 rounded-full pr-1 pl-2.5 text-xs">
            {skill}
            <button
              type="button"
              aria-label={`Remove ${skill}`}
              disabled={disabled}
              className="grid size-4 place-items-center rounded-full hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              onClick={(e) => {
                e.stopPropagation()
                setProblem('')
                onChange(value.filter((s) => s !== skill))
              }}
            >
              <XIcon className="size-3" aria-hidden />
            </button>
          </Badge>
        ))}
        <input
          id={id}
          value={draft}
          disabled={disabled || full}
          placeholder={full ? `Up to ${maxItems} skills` : value.length ? '' : placeholder}
          onChange={(e) => {
            // Comma handled here, not on keydown: phone keyboards insert text without key events.
            const text = e.target.value
            if (text.includes(',')) commit(text, true)
            else setDraft(text)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit(draft, false)
            } else if (e.key === 'Backspace' && draft === '' && value.length > 0) {
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={() => commit(draft, false)}
          className="h-6 min-w-[8ch] flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
      </div>
      {problem && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}
