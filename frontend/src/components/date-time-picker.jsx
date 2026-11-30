import { useState } from 'react'
import { format } from 'date-fns'
import { CalendarIcon, ClockIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

// Every 15 minutes, 00:00 to 23:45.
const TIMES = Array.from({ length: 96 }, (_, i) =>
  `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`,
)

/**
 * Date (shadcn Calendar in a Popover) plus a time (shadcn Select, 15-minute steps).
 * Value is a local "YYYY-MM-DDTHH:mm" string, the same shape the old datetime-local input used,
 * so callers convert it with new Date(value) exactly as before.
 */
export function DateTimePicker({ id, value, onChange, minDate, defaultTime = '09:00', disabled = false }) {
  const [open, setOpen] = useState(false)
  const [datePart, timePart] = value ? value.split('T') : ['', '']
  const selected = datePart ? new Date(`${datePart}T00:00`) : undefined
  const times = !timePart || TIMES.includes(timePart) ? TIMES : [...TIMES, timePart].sort()

  return (
    <div className="flex gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          disabled={disabled}
          render={
            <Button
              id={id}
              variant="outline"
              className={cn('h-9 flex-1 justify-start font-normal', !selected && 'text-muted-foreground')}
            />
          }
        >
          <CalendarIcon aria-hidden />
          {selected ? format(selected, 'EEE d MMM yyyy') : 'Pick a date'}
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selected}
            defaultMonth={selected ?? minDate}
            disabled={minDate ? { before: minDate } : undefined}
            onSelect={(day) => {
              if (!day) return
              onChange(`${format(day, 'yyyy-MM-dd')}T${timePart || defaultTime}`)
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
      <Select
        value={timePart || null}
        disabled={disabled || !datePart}
        onValueChange={(t) => datePart && t && onChange(`${datePart}T${t}`)}
      >
        <SelectTrigger aria-label="Time" className="h-9 w-[7.5rem]">
          <ClockIcon aria-hidden className="text-muted-foreground" />
          <SelectValue placeholder="Time" />
        </SelectTrigger>
        <SelectContent className="max-h-64" alignItemWithTrigger={false} align="end">
          {times.map((t) => (
            <SelectItem key={t} value={t}>
              {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
