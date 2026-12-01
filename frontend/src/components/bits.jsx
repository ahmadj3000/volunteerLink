import { SparklesIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const tone = {
  pending: 'bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200',
  accepted: 'bg-secondary text-secondary-foreground',
  approved: 'bg-secondary text-secondary-foreground',
  open: 'bg-secondary text-secondary-foreground',
  rejected: 'bg-destructive/10 text-destructive',
  expired: 'bg-muted text-muted-foreground',
  closed: 'bg-muted text-muted-foreground',
  cancelled: 'bg-muted text-muted-foreground',
}

export function StatusBadge({ status }) {
  return <Badge className={cn('capitalize', tone[status] ?? 'bg-muted text-muted-foreground')}>{status}</Badge>
}

export function CrisisBadge() {
  return <Badge variant="destructive">Urgent crisis response</Badge>
}

/**
 * Match score from the Volunteer API, 0 to 1: profile-to-opportunity similarity
 * stretched so a perfect fit reaches 1, then lowered for missing skills, a time outside
 * the volunteer's availability, or a different place (see docs/matching.md). Weak
 * matches can be exactly 0. Shown as a percentage of a perfect match.
 */
export function MatchScore({ value, className }) {
  if (typeof value !== 'number') return null
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium tabular-nums text-secondary-foreground',
        className,
      )}
    >
      <SparklesIcon className="size-3" aria-hidden />
      {percent}% match
    </span>
  )
}

export function Meta({ icon, children }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground [&_svg]:size-3.5">
      {icon}
      {children}
    </span>
  )
}

export function Empty({ title, children }) {
  return (
    <div className="rounded-[10px] border border-dashed p-[15px] text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-[46ch] text-sm text-muted-foreground">{children}</div>}
    </div>
  )
}

export function Notice({ children, tone: kind = 'warning' }) {
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-[10px] border p-[15px] text-sm',
        kind === 'error'
          ? 'border-destructive/30 bg-destructive/5 text-destructive'
          : kind === 'success'
            ? 'border-primary/25 bg-secondary text-secondary-foreground'
            : 'border-amber-300/60 bg-amber-50 text-amber-950 dark:border-amber-300/20 dark:bg-amber-400/10 dark:text-amber-100',
      )}
    >
      {children}
    </div>
  )
}

function RowSkeleton({ index }) {
  // Offset each row's pulse a little so the list doesn't flash in lockstep.
  const delay = { animationDelay: `${index * 120}ms` }
  return (
    <div className="grid gap-3 rounded-[10px] p-[15px] md:grid-cols-[1fr_auto] md:items-center">
      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <Skeleton className="h-4 w-1/2 max-w-80" style={delay} />
          <Skeleton className="h-3 w-3/4 max-w-[28rem]" style={delay} />
        </div>
        <div className="flex flex-wrap gap-4">
          <Skeleton className="h-3 w-20" style={delay} />
          <Skeleton className="h-3 w-32" style={delay} />
          <Skeleton className="h-3 w-24" style={delay} />
        </div>
      </div>
      <Skeleton className="h-8 w-20 rounded-lg" style={delay} />
    </div>
  )
}

function FormSkeleton() {
  return (
    <div className="grid max-w-3xl gap-5 rounded-[10px] border bg-card p-[15px]">
      <div className="grid gap-5 md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="grid gap-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
        ))}
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="grid gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className={i ? 'h-24 w-full rounded-lg' : 'h-9 w-full rounded-lg'} />
        </div>
      ))}
      <Skeleton className="h-9 w-32 rounded-lg" />
    </div>
  )
}

/**
 * Loading state shaped like the content it replaces. `children` is the
 * screen-reader text. variant: 'rows' (lists), 'form', or 'dashboard'.
 */
export function Loading({ children, variant = 'rows', rows = 3 }) {
  const label = <span className="sr-only">{children}</span>

  if (variant === 'form') {
    return (
      <div role="status" aria-live="polite">
        {label}
        <div aria-hidden><FormSkeleton /></div>
      </div>
    )
  }

  if (variant === 'dashboard') {
    return (
      <div role="status" aria-live="polite">
        {label}
        <div aria-hidden className="grid gap-[15px] xl:grid-cols-[1fr_380px]">
          <div className="grid gap-1 rounded-[10px] border bg-card py-[15px]">
            <Skeleton className="mx-[15px] h-4 w-40" />
            {Array.from({ length: rows }, (_, i) => <RowSkeleton key={i} index={i} />)}
          </div>
          <div className="grid content-start gap-2 rounded-[10px] border bg-card p-[15px]">
            <Skeleton className="h-4 w-36" />
            {Array.from({ length: rows }, (_, i) => (
              <Skeleton key={i} className="h-24 w-full rounded-[10px]" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div role="status" aria-live="polite">
      {label}
      <div aria-hidden className="grid gap-1">
        {Array.from({ length: rows }, (_, i) => <RowSkeleton key={i} index={i} />)}
      </div>
    </div>
  )
}

export function SkillChips({ skills }) {
  if (!skills?.length) return null
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Skills">
      {skills.map((s) => (
        <li key={s} className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">
          {s}
        </li>
      ))}
    </ul>
  )
}
