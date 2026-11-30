import { z } from 'zod'
import { WIDGET_API_VERSION, type WidgetManifest } from '../../api'

/** true if Intl knows the IANA zone (works in main and UI). */
export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Formatting for the View (pure, de-DE, 24 h; timeZone undefined = local).
// Lives here because the manifest is the module shared by main, UI and tests.
// ---------------------------------------------------------------------------
export interface ClockText {
  /** "14:05" */
  hm: string
  /** "07" */
  seconds: string
  /** "Montag, 30. November" */
  date: string
}

export function formatClock(date: Date, timeZone?: string): ClockText {
  const tz = timeZone ? { timeZone } : {}
  const parts = new Intl.DateTimeFormat('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    ...tz,
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '00'
  return {
    hm: `${get('hour')}:${get('minute')}`,
    seconds: get('second'),
    date: new Intl.DateTimeFormat('de-DE', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      ...tz,
    }).format(date),
  }
}

/** Offset of a zone to UTC in minutes at this instant (e.g. Berlin in winter: 60). */
export function zoneOffsetMinutes(date: Date, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(date)
  const n = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? '0')
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'))
  const exact = Math.floor(date.getTime() / 60_000) * 60_000
  return Math.round((asUtc - exact) / 60_000)
}

/** "+6 h", "−5:30 h", "gleiche Zeit": second zone relative to `baseZone` (default local). */
export function zoneDiffLabel(date: Date, zone: string, baseZone?: string): string {
  const diff = zoneOffsetMinutes(date, zone) - zoneOffsetMinutes(date, baseZone)
  if (diff === 0) return 'gleiche Zeit'
  const sign = diff > 0 ? '+' : '−'
  const abs = Math.abs(diff)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  return `${sign}${String(h)}${m ? `:${String(m).padStart(2, '0')}` : ''} h`
}

/** Milliseconds until the next full second (showSeconds) or minute. */
export function msUntilNextTick(now: Date, showSeconds: boolean): number {
  const ms = now.getTime()
  const step = showSeconds ? 1000 : 60_000
  return step - (ms % step) + 5
}

export const configSchema = z.object({
  showSeconds: z.boolean().default(false),
  showDate: z.boolean().default(true),
  /** IANA zone, e.g. "America/New_York"; empty = no second clock. */
  secondZone: z
    .string()
    .trim()
    .max(64)
    .refine((v) => v === '' || isValidTimeZone(v), { error: 'Unbekannte Zeitzone' })
    .default(''),
  secondZoneName: z.string().trim().max(32).default(''),
})
export type ClockConfig = z.infer<typeof configSchema>

export const manifest: WidgetManifest<ClockConfig> = {
  type: 'clock',
  name: 'Uhr',
  description: 'Uhrzeit und Datum, optional mit Sekunden und einer zweiten Zeitzone.',
  version: '1.0.0',
  apiVersion: WIDGET_API_VERSION,
  configSchema,
  defaults: { showSeconds: false, showDate: true, secondZone: '', secondZoneName: '' },
  fields: [
    { key: 'showSeconds', label: 'Sekunden anzeigen', kind: 'boolean' },
    { key: 'showDate', label: 'Datum anzeigen', kind: 'boolean' },
    {
      key: 'secondZone',
      label: 'Zweite Zeitzone',
      kind: 'text',
      placeholder: 'z.B. America/New_York',
      help: 'IANA-Name der Zeitzone, leer lassen für keine zweite Uhr.',
    },
    {
      key: 'secondZoneName',
      label: 'Name der zweiten Zeitzone',
      kind: 'text',
      placeholder: 'z.B. New York',
    },
  ],
}
