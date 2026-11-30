import { describe, expect, it } from 'vitest'
import {
  configSchema,
  formatClock,
  isValidTimeZone,
  manifest,
  msUntilNextTick,
  zoneDiffLabel,
  zoneOffsetMinutes,
} from './manifest'
import { createProvider } from './provider'
import { fakeCtx } from '../_shared/fake-ctx'

// 2026-11-30 13:05:07 UTC = 14:05:07 in Berlin (CET, +1).
const T = new Date('2026-11-30T13:05:07.250Z')

describe('clock', () => {
  it('formats time and date in de-DE, 24 h', () => {
    expect(formatClock(T, 'Europe/Berlin')).toEqual({
      hm: '14:05',
      seconds: '07',
      date: 'Montag, 30. November',
    })
    expect(formatClock(new Date('2026-11-30T23:30:00Z'), 'Europe/Berlin').hm).toBe('00:30')
    expect(formatClock(new Date('2026-11-30T23:30:00Z'), 'Europe/Berlin').date).toBe(
      'Dienstag, 1. Dezember',
    )
  })

  it('zone offsets and difference labels', () => {
    expect(zoneOffsetMinutes(T, 'Europe/Berlin')).toBe(60)
    expect(zoneOffsetMinutes(T, 'America/New_York')).toBe(-300)
    expect(zoneOffsetMinutes(T, 'Asia/Kolkata')).toBe(330)
    expect(zoneDiffLabel(T, 'America/New_York', 'Europe/Berlin')).toBe('−6 h')
    expect(zoneDiffLabel(T, 'Asia/Kolkata', 'Europe/Berlin')).toBe('+4:30 h')
    expect(zoneDiffLabel(T, 'Europe/Paris', 'Europe/Berlin')).toBe('gleiche Zeit')
  })

  it('next tick on the full second or minute', () => {
    expect(msUntilNextTick(T, true)).toBe(755)
    expect(msUntilNextTick(T, false)).toBe(60_000 - 7250 + 5)
  })

  it('schema: defaults, zone validation', () => {
    expect(configSchema.parse({})).toEqual(manifest.defaults)
    expect(configSchema.parse(manifest.defaults)).toEqual(manifest.defaults)
    expect(isValidTimeZone('Asia/Tokyo')).toBe(true)
    expect(configSchema.safeParse({ secondZone: 'Mars/Olympus' }).success).toBe(false)
    expect(
      configSchema.safeParse({ secondZone: 'Asia/Tokyo', secondZoneName: 'Tokio' }).success,
    ).toBe(true)
    expect(manifest.secrets ?? []).toEqual([])
    expect(manifest.actions ?? {}).toEqual({})
  })

  it('provider only reports ok', () => {
    const ctx = fakeCtx(manifest.defaults)
    const p = createProvider(ctx)
    void p.start()
    expect(ctx.last()).toEqual({ status: 'ok', data: null, error: null })
    void p.stop()
  })
})
