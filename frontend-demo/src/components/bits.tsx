import type { ReactNode } from "react"
import { SparklesIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { ApplicationStatus, NgoStatus } from "@/data/types"

const tone: Record<ApplicationStatus | NgoStatus | "open" | "closed", string> = {
  pending: "bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200",
  accepted: "bg-secondary text-secondary-foreground",
  approved: "bg-secondary text-secondary-foreground",
  open: "bg-secondary text-secondary-foreground",
  rejected: "bg-destructive/10 text-destructive",
  expired: "bg-muted text-muted-foreground",
  closed: "bg-muted text-muted-foreground",
}

export function StatusBadge({ status }: { status: keyof typeof tone }) {
  return <Badge className={cn("capitalize", tone[status])}>{status}</Badge>
}

export function CrisisBadge() {
  return <Badge variant="destructive">Urgent crisis response</Badge>
}

/** Match score (0 to 1) shown as a percentage of a perfect match. */
export function MatchScore({ value, className }: { value: number | null; className?: string }) {
  if (value === null) return <span className="text-xs text-muted-foreground">Not scored yet</span>
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium tabular-nums text-secondary-foreground",
        className,
      )}
    >
      <SparklesIcon className="size-3" aria-hidden />
      {Math.round(Math.max(0, Math.min(1, value)) * 100)}% match
    </span>
  )
}

export function Capacity({ accepted, capacity }: { accepted: number; capacity: number }) {
  const full = accepted >= capacity
  return (
    <span className={cn("text-xs tabular-nums", full ? "font-medium text-destructive" : "text-muted-foreground")}>
      {accepted} / {capacity} accepted{full ? ", full" : ""}
    </span>
  )
}

export function Meta({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground [&_svg]:size-3.5">
      {icon}
      {children}
    </span>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[10px] border border-dashed p-[15px] text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-[46ch] text-sm text-muted-foreground">{children}</div>}
    </div>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-[10px] border border-amber-300/60 bg-amber-50 p-[15px] text-sm text-amber-950 dark:border-amber-300/20 dark:bg-amber-400/10 dark:text-amber-100">
      {children}
    </div>
  )
}
