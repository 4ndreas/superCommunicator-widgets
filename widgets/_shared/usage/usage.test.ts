import { describe, expect, it } from 'vitest'
import {
  formatDuration,
  formatResetAt,
  isStale,
  normalizeMinutes,
  normalizePercent,
  normalizeResetsAt,
  standText,
  whenText,
  usageLevel,
  usageRow,
  windowLabel,
} from './manifest'

describe('usage helpers', () => {
  it('resets_at: Unix seconds (documented), ms, numeric string, ISO; junk is null', () => {
    const iso = '2026-11-30T12:00:00.000Z'
    const s = Date.parse(iso) / 1000
    expect(normalizeResetsAt(s)).toBe(iso)
    expect(normalizeResetsAt(s * 1000)).toBe(iso)
    expect(normalizeResetsAt(String(s))).toBe(iso)
    expect(normalizeResetsAt(iso)).toBe(iso)
    expect(normalizeResetsAt(0)).toBeNull()
    expect(normalizeResetsAt('soon')).toBeNull()
    expect(normalizeResetsAt(null)).toBeNull()
    expect(normalizeResetsAt(1e20)).toBeNull()
  })

  it('percent and minutes', () => {
    expect(normalizePercent('12.5')).toBe(12.5)
    expect(normalizePercent(-3)).toBe(0)
    expect(normalizePercent(130)).toBe(130)
    expect(normalizePercent('x')).toBeNull()
    expect(normalizeMinutes(300)).toBe(300)
    expect(normalizeMinutes(0)).toBeNull()
    expect(normalizeMinutes('10080')).toBe(10_080)
  })

  it('window labels are generic from window_minutes', () => {
    expect(windowLabel(300)).toBe('5 Stunden')
    expect(windowLabel(60)).toBe('Stunde')
    expect(windowLabel(10_080)).toBe('Woche')
    expect(windowLabel(20_160)).toBe('2 Wochen')
    expect(windowLabel(1440)).toBe('Tag')
    expect(windowLabel(4320)).toBe('3 Tage')
    expect(windowLabel(90)).toBe('90 Minuten')
    expect(windowLabel(null)).toBe('Fenster')
  })

  it('durations and reset times', () => {
    expect(formatDuration(62 * 60_000)).toBe('1h 2m')
    expect(formatDuration((4 * 24 + 22) * 3_600_000 + 5 * 60_000)).toBe('4d 22h')
    expect(formatDuration(12 * 60_000 + 30_000)).toBe('12m')
    expect(formatDuration(30_000)).toBe('<1m')
    // Local time, independent of the test machine's zone.
    const now = new Date(2026, 10, 30, 10, 0).getTime()
    expect(formatResetAt(new Date(2026, 10, 30, 14, 5).getTime(), now)).toBe('14:05')
    expect(formatResetAt(new Date(2026, 11, 4, 9, 0).getTime(), now)).toBe('Fr 09:00')
    expect(formatResetAt(new Date(2026, 11, 12, 9, 0).getTime(), now)).toBe('12.12. 09:00')
  })

  it('levels: olive below 80, mustard from 80, error from 95', () => {
    expect(usageLevel(79.9)).toBe('normal')
    expect(usageLevel(80)).toBe('high')
    expect(usageLevel(95)).toBe('critical')
    expect(usageLevel(null)).toBe('normal')
  })

  it('row: elapsed share, countdown, expired window', () => {
    const now = Date.parse('2026-11-30T10:00:00Z')
    const row = usageRow(
      { key: 'five_hour', usedPercent: 23.5, windowMinutes: 300, resetsAt: '2026-11-30T11:02:00Z' },
      now,
    )
    expect(row).toMatchObject({
      label: '5 Stunden',
      percent: 24,
      barPercent: 24,
      level: 'normal',
      resetsIn: '1h 2m',
      expired: false,
    })
    expect(row.elapsed).toBeCloseTo(1 - 62 / 300, 5)
    const old = usageRow(
      { key: 'five_hour', usedPercent: 90, windowMinutes: 300, resetsAt: '2026-11-30T09:00:00Z' },
      now,
    )
    expect(old).toMatchObject({ expired: true, percent: null, elapsed: 1, resetsIn: null })
    const over = usageRow({ key: 'p', usedPercent: 130, windowMinutes: null, resetsAt: null }, now)
    expect(over).toMatchObject({ percent: 130, barPercent: 100, level: 'critical', elapsed: null })
  })

  it('stale and Stand text', () => {
    const now = Date.parse('2026-11-30T10:00:00Z')
    expect(isStale('2026-11-30T09:45:00Z', now, 30)).toBe(false)
    expect(isStale('2026-11-30T09:15:00Z', now, 30)).toBe(true)
    expect(isStale(null, now, 30)).toBe(true)
    expect(standText(new Date(2026, 10, 30, 9, 5).toISOString())).toBe('Stand 09:05')
    const today = new Date(2026, 10, 30, 18, 0).getTime()
    expect(whenText(new Date(2026, 10, 30, 14, 23).toISOString(), today)).toBe('14:23')
    expect(whenText(new Date(2026, 10, 29, 14, 23).toISOString(), today)).toBe('29.11. 14:23')
    expect(whenText(null, today)).toBeNull()
  })
})
