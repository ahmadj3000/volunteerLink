import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"

export interface Stat {
  label: string
  value: number | string
  note: ReactNode
  icon: LucideIcon
}

/** Green band with a title and an optional action, then stat cards overlapping its lower edge. */
export function PageHeader({
  title,
  subtitle,
  action,
  stats,
}: {
  title: string
  subtitle: string
  action?: ReactNode
  stats?: Stat[]
}) {
  return (
    <section className="band-texture rounded-[10px] p-[15px] text-band-foreground">
      <div className="flex flex-wrap items-center justify-between gap-[15px]">
        <div>
          <h1 className="text-2xl leading-[1.1] font-semibold tracking-[-0.02em] md:text-[28px]">{title}</h1>
          <p className="mt-1 text-sm leading-snug text-band-foreground/80">{subtitle}</p>
        </div>
        {action}
      </div>

      {stats && (
        <div className="mt-[15px] grid grid-cols-1 gap-[15px] sm:grid-cols-2 xl:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="rounded-[10px] bg-card p-[15px] text-card-foreground shadow-sm shadow-band/20">
              <div className="flex items-center gap-2 text-sm font-medium">
                <span className="grid size-7 place-items-center rounded-lg bg-secondary text-secondary-foreground">
                  <s.icon className="size-4" aria-hidden />
                </span>
                {s.label}
              </div>
              <p className="mt-[15px] text-3xl leading-none font-semibold tabular-nums tracking-[-0.02em]">{s.value}</p>
              <p className="mt-1.5 text-sm leading-snug text-muted-foreground">{s.note}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
