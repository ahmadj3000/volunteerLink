import { Link } from 'react-router-dom'
import { CalendarIcon, MapPinIcon, UsersRoundIcon } from 'lucide-react'
import { CrisisBadge, Meta, SkillChips, StatusBadge } from '@/components/bits'
import { formatDateTime } from '@/lib/format'

/**
 * One opportunity as a list row. Shows only fields the APIs return:
 * title, description, location, dates, capacity, skills, isCrisis (and status for an NGO's own posts).
 */
export function OpportunityRow({ opportunity: o, actions, aside, showStatus = false, showDescription = true }) {
  return (
    <article className="grid gap-3 rounded-[10px] p-[15px] transition-colors hover:bg-muted/40 md:grid-cols-[1fr_auto] md:items-center">
      <div className="grid gap-3">
        <div className="grid gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="leading-tight font-medium tracking-[-0.005em]">
              <Link
                to={`/opportunities/${encodeURIComponent(o.opportunityId)}`}
                state={{ opportunity: o }}
                className="underline-offset-4 hover:text-primary hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {o.title}
              </Link>
            </h3>
            {o.isCrisis && <CrisisBadge />}
            {showStatus && o.status && <StatusBadge status={o.status} />}
          </div>
          {showDescription && o.description && (
            <p className="line-clamp-2 max-w-[75ch] text-sm leading-snug whitespace-pre-wrap text-muted-foreground">
              {o.description}
            </p>
          )}
        </div>
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {o.location && <Meta icon={<MapPinIcon aria-hidden />}>{o.location}</Meta>}
            <Meta icon={<CalendarIcon aria-hidden />}>
              {formatDateTime(o.startAt)}
              {o.endAt && <> to {formatDateTime(o.endAt)}</>}
            </Meta>
            {o.capacity != null && (
              <Meta icon={<UsersRoundIcon aria-hidden />}>{o.capacity} volunteers</Meta>
            )}
            {aside}
          </div>
          <SkillChips skills={o.skills} />
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2 md:justify-end">{actions}</div>}
    </article>
  )
}
