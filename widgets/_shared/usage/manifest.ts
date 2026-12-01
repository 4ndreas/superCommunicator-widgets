/**
 * Shared, pure code of the usage widgets (claude-usage, codex-usage): data
 * model, normalising raw values, and the numbers and texts the shared View
 * (UsageRows.svelte) shows. Importable in main, UI and tests (no Node, no DOM).
 *
 * The file is called manifest.ts only because the app's UI typecheck includes
 * `widgets/** /manifest.ts` and `*.svelte` (tsconfig.web.json); it is NOT a
 * widget manifest and is not in any registry.
 */

/** One limit window as published by the providers (raw values, no texts). */
export interface UsageWindow {
  /** Stable key, e.g. "five_hour", "seven_day", "primary". */
  key: string
  /** 0 to 100, may exceed 100 (Codex); null when unknown. */
  usedPercent: number | null
  /** Window length in minutes (300 = 5 h, 10080 = 7 days); null when unknown. */
  windowMinutes: number | null
  /** ISO time of the reset; null when unknown. */
  resetsAt: string | null
  /** Optional name instead of the generic one from windowMinutes (e.g. "Woche Opus"). */
  label?: string
}

export interface UsageData {
  windows: UsageWindow[]
  /** ISO time the numbers were captured (statusline file, Codex event). */
  capturedAt: string | null
  /** Small caption, e.g. model name or plan; null = none. */
  source: string | null
}

const MIN_MS = 60_000
const HOUR_MS = 60 * MIN_MS
const DAY_MS = 24 * HOUR_MS
/** Plausible range for timestamps: 2001 to 2100. */
const MIN_TS_MS = 978_307_200_000
const MAX_TS_MS = 4_102_444_800_000

function finite(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}

/** Percentage as number (tolerates numeric strings), clamped to 0 to 1000. */
export function normalizePercent(v: unknown): number | null {
  const n = finite(v)
  if (n === null) return null
  return Math.min(1000, Math.max(0, n))
}

/** Window length in minutes (positive integer up to one year) or null. */
export function normalizeMinutes(v: unknown): number | null {
  const n = finite(v)
  if (n === null || n <= 0 || n > 527_040) return null
  return Math.round(n)
}

/**
 * Reset time to ISO. Documented unit is Unix seconds (Claude statusline,
 * Codex protocol); tolerated: milliseconds (> 1e12), numeric strings, ISO.
 * Implausible values give null.
 */
export function normalizeResetsAt(v: unknown): string | null {
  let ms: number | null = null
  const n = finite(v)
  if (n !== null) {
    ms = n > 1e12 ? n : n * 1000
  } else if (typeof v === 'string') {
    const t = Date.parse(v)
    ms = Number.isNaN(t) ? null : t
  }
  if (ms === null || ms < MIN_TS_MS || ms > MAX_TS_MS) return null
  return new Date(ms).toISOString()
}

/** Generic German name of a window from its length: 300 -> "5 Stunden", 10080 -> "Woche". */
export function windowLabel(minutes: number | null): string {
  if (minutes === null) return 'Fenster'
  const plural = (n: number, one: string, many: string): string =>
    n === 1 ? one : `${String(n)} ${many}`
  if (minutes % 10_080 === 0) return plural(minutes / 10_080, 'Woche', 'Wochen')
  if (minutes % 1440 === 0) return plural(minutes / 1440, 'Tag', 'Tage')
  if (minutes % 60 === 0) return plural(minutes / 60, 'Stunde', 'Stunden')
  return `${String(minutes)} Minuten`
}

/** "4d 22h", "1h 2m", "12m", "<1m". */
export function formatDuration(ms: number): string {
  if (ms < MIN_MS) return '<1m'
  const d = Math.floor(ms / DAY_MS)
  const h = Math.floor((ms % DAY_MS) / HOUR_MS)
  const m = Math.floor((ms % HOUR_MS) / MIN_MS)
  if (d > 0) return `${String(d)}d ${String(h)}h`
  if (h > 0) return `${String(h)}h ${String(m)}m`
  return `${String(m)}m`
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const two = (n: number): string => String(n).padStart(2, '0')

/**
 * Reset time in local time: "14:05" today, "Fr 09:00" within 6 days,
 * otherwise "02.12. 09:00".
 */
export function formatResetAt(resetMs: number, nowMs: number): string {
  const r = new Date(resetMs)
  const n = new Date(nowMs)
  const time = `${two(r.getHours())}:${two(r.getMinutes())}`
  const sameDay =
    r.getFullYear() === n.getFullYear() &&
    r.getMonth() === n.getMonth() &&
    r.getDate() === n.getDate()
  if (sameDay) return time
  if (resetMs - nowMs < 6 * DAY_MS && resetMs > nowMs)
    return `${WEEKDAYS[r.getDay()] ?? ''} ${time}`
  return `${two(r.getDate())}.${two(r.getMonth() + 1)}. ${time}`
}

export type UsageLevel = 'normal' | 'high' | 'critical'

/** Bar colour: below 80 % normal (olive), from 80 % high (mustard), from 95 % critical. */
export function usageLevel(percent: number | null): UsageLevel {
  if (percent === null) return 'normal'
  if (percent >= 95) return 'critical'
  if (percent >= 80) return 'high'
  return 'normal'
}

/** What one row of the View shows, recomputed every minute from the raw window. */
export interface UsageRow {
  key: string
  label: string
  /** Rounded for display; null = unknown. */
  percent: number | null
  /** 0 to 100 for the bar. */
  barPercent: number
  level: UsageLevel
  /** 0 to 1 share of the window that has passed; null = unknown. */
  elapsed: number | null
  /** "1h 2m"; null = unknown. */
  resetsIn: string | null
  /** "14:05"; null = unknown. */
  resetsAt: string | null
  /** resets_at lies in the past: the window started over, the value is outdated. */
  expired: boolean
}

export function usageRow(w: UsageWindow, nowMs: number): UsageRow {
  const resetMs = w.resetsAt ? Date.parse(w.resetsAt) : Number.NaN
  const hasReset = !Number.isNaN(resetMs)
  const expired = hasReset && resetMs <= nowMs
  const windowMs = w.windowMinutes !== null ? w.windowMinutes * MIN_MS : null
  let elapsed: number | null = null
  if (hasReset && windowMs !== null) {
    elapsed = expired ? 1 : Math.min(1, Math.max(0, 1 - (resetMs - nowMs) / windowMs))
  }
  const percent = expired || w.usedPercent === null ? null : Math.round(w.usedPercent)
  return {
    key: w.key,
    label: w.label ?? windowLabel(w.windowMinutes),
    percent,
    barPercent: percent === null ? 0 : Math.min(100, percent),
    level: usageLevel(percent),
    elapsed,
    resetsIn: hasReset && !expired ? formatDuration(resetMs - nowMs) : null,
    resetsAt: hasReset && !expired ? formatResetAt(resetMs, nowMs) : null,
    expired,
  }
}

/** Milliseconds until the next full minute (View timer). */
export function msUntilNextMinute(nowMs: number): number {
  return MIN_MS - (nowMs % MIN_MS) + 50
}

/** "14:05" in local time, null for missing or invalid times. */
export function clockTime(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : `${two(d.getHours())}:${two(d.getMinutes())}`
}

/** "14:05" today, otherwise "29.11. 14:05" (local time); null for missing times. */
export function whenText(iso: string | null, nowMs: number): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const n = new Date(nowMs)
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`
  const sameDay =
    d.getFullYear() === n.getFullYear() &&
    d.getMonth() === n.getMonth() &&
    d.getDate() === n.getDate()
  return sameDay ? time : `${two(d.getDate())}.${two(d.getMonth() + 1)}. ${time}`
}

/** "Stand 14:05" for status lines. */
export function standText(iso: string | null): string {
  const t = clockTime(iso)
  return t ? `Stand ${t}` : 'Stand unbekannt'
}

/** Loose view of state.data for manifest helpers (subtitle, diagnostics); null if not an object. */
export function dataRecord(data: unknown): Record<string, unknown> | null {
  return typeof data === 'object' && data !== null && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null
}

/** String field of a data record or null. */
export function textField(data: Record<string, unknown> | null, key: string): string | null {
  const v = data?.[key]
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

/** true when `capturedAt` is older than `staleAfterMin` minutes. */
export function isStale(capturedAt: string | null, nowMs: number, staleAfterMin: number): boolean {
  if (!capturedAt) return true
  const t = Date.parse(capturedAt)
  return Number.isNaN(t) || nowMs - t > staleAfterMin * MIN_MS
}
