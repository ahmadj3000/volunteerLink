import { useState, type KeyboardEvent } from "react"
import { XIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

/**
 * Free-text skills field. Typing a comma or pressing Enter turns the text into a pill.
 * Mirrors the backend rules: lowercased, trimmed, no duplicates, max length per skill and count.
 */
export function SkillsInput({
  id,
  value,
  onChange,
  maxItems = 30,
  maxLength = 40,
  placeholder = "Type a skill, then a comma",
}: {
  id?: string
  value: string[]
  onChange: (skills: string[]) => void
  maxItems?: number
  maxLength?: number
  placeholder?: string
}) {
  const [draft, setDraft] = useState("")
  const full = value.length >= maxItems

  function add(parts: string[]) {
    const next = [...value]
    for (const raw of parts) {
      const s = raw.trim().toLowerCase().slice(0, maxLength)
      if (s && !next.includes(s) && next.length < maxItems) next.push(s)
    }
    if (next.length !== value.length) onChange(next)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault()
      add([draft])
      setDraft("")
    } else if (e.key === "Backspace" && draft === "" && value.length > 0) {
      onChange(value.slice(0, -1))
    }
  }

  return (
    <div
      className={cn(
        "flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-lg border border-input bg-transparent px-2 py-1.5 text-sm transition-colors",
        "focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30",
      )}
      onClick={(e) => (e.currentTarget.querySelector("input") as HTMLInputElement | null)?.focus()}
    >
      {value.map((skill) => (
        <Badge key={skill} variant="secondary" className="h-6 gap-1 rounded-full pr-1 pl-2.5 text-xs">
          {skill}
          <button
            type="button"
            aria-label={`Remove ${skill}`}
            className="grid size-4 place-items-center rounded-full hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            onClick={(e) => {
              e.stopPropagation()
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
        disabled={full}
        placeholder={full ? `Up to ${maxItems} skills` : value.length ? "" : placeholder}
        onChange={(e) => {
          // Handle the comma here, not in keydown: phone keyboards and autofill insert text without key events.
          const text = e.target.value
          if (!text.includes(",")) return setDraft(text)
          const parts = text.split(",")
          setDraft(parts.pop() ?? "")
          add(parts)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          add([draft])
          setDraft("")
        }}
        className="h-6 min-w-[8ch] flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
      />
    </div>
  )
}
