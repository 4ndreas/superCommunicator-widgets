import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeCtx } from '../_shared/fake-ctx'
import { configSchema, isFolderSetting, manifest, type CodexUsageData } from './manifest'
import { createCodexUsageProvider } from './provider'
import {
  findRolloutFiles,
  latestUsage,
  limitsToWindows,
  readTailLines,
  resolveCodexHome,
  tokenCountLimits,
} from './rollout'

const FIXTURES = path.join(import.meta.dirname, 'fixtures')
const MARKER = 'SECRET-CONVERSATION-MARKER'

let home = ''
let sessions = ''
const NEW = path.join(
  '2026',
  '11',
  '30',
  'rollout-2026-11-30T09-00-00-00000000-0000-4000-8000-00000000000a.jsonl',
)
const OLD = path.join(
  '2026',
  '11',
  '29',
  'rollout-2026-11-29T18-00-00-00000000-0000-4000-8000-00000000000b.jsonl',
)

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-codex-usage-'))
  fs.cpSync(path.join(FIXTURES, 'codex-home'), home, { recursive: true })
  sessions = path.join(home, 'sessions')
  const t = (iso: string): Date => new Date(iso)
  fs.utimesSync(path.join(sessions, OLD), t('2026-11-29T18:10:00Z'), t('2026-11-29T18:10:00Z'))
  fs.utimesSync(path.join(sessions, NEW), t('2026-11-30T09:00:23Z'), t('2026-11-30T09:00:23Z'))
})
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true })
})

describe('codex rollout parsing', () => {
  it('home folder: setting, ~, $CODEX_HOME, default', () => {
    expect(resolveCodexHome('/data/codex', {}, '/home/a')).toBe('/data/codex')
    expect(resolveCodexHome('~/x', {}, '/home/a')).toBe(path.join('/home/a', 'x'))
    expect(resolveCodexHome('', { CODEX_HOME: '/opt/codex' }, '/home/a')).toBe('/opt/codex')
    expect(resolveCodexHome('', { CODEX_HOME: ' ' }, '/home/a')).toBe(
      path.join('/home/a', '.codex'),
    )
    expect(isFolderSetting('C:\\Users\\a\\.codex')).toBe(true)
    expect(isFolderSetting('relative/dir')).toBe(false)
    expect(isFolderSetting('C:/Users/a/.codex')).toBe(true)
    // UNC and device paths (security review M1).
    for (const bad of [
      '\\\\server\\share',
      '//server/share',
      '\\\\?\\C:\\x',
      '\\\\.\\pipe\\x',
      '/\\server',
    ]) {
      expect(isFolderSetting(bad), bad).toBe(false)
      expect(configSchema.safeParse({ codexHome: bad }).success).toBe(false)
    }
    expect(manifest.pathFields).toEqual(['codexHome'])
  })

  it('only top-level event_msg/token_count lines count', () => {
    expect(tokenCountLimits('{"type":"session_meta","payload":{}}')).toBeNull()
    expect(tokenCountLimits('not json')).toBeNull()
    expect(
      tokenCountLimits('{"type":"event_msg","payload":{"type":"token_count","rate_limits":null}}'),
    ).toBeNull()
    const msg = JSON.stringify({
      type: 'response_item',
      payload: { text: '{"type":"event_msg","payload":{"type":"token_count","rate_limits":{}}}' },
    })
    expect(tokenCountLimits(msg)).toBeNull()
    const hit = tokenCountLimits(
      '{"timestamp":"2026-11-30T09:00:10.000Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":1}}}}',
    )
    expect(hit?.timestamp).toBe('2026-11-30T09:00:10.000Z')
  })

  it('field variants: resets_at, resets_in_seconds, flat 0.40 layout', () => {
    const ts = '2026-11-30T10:00:00.000Z'
    expect(
      limitsToWindows(
        {
          primary: { used_percent: 12, window_minutes: 300, resets_at: 1796058000 },
          secondary: null,
        },
        ts,
      ),
    ).toEqual([
      {
        key: 'primary',
        usedPercent: 12,
        windowMinutes: 300,
        resetsAt: new Date(1796058000 * 1000).toISOString(),
      },
    ])
    expect(
      limitsToWindows(
        { primary: { used_percent: 55, window_minutes: 300, resets_in_seconds: 3600 } },
        ts,
      )[0]?.resetsAt,
    ).toBe('2026-11-30T11:00:00.000Z')
    expect(
      limitsToWindows(
        {
          primary_used_percent: 40,
          secondary_used_percent: 10,
          primary_window_minutes: 300,
          secondary_window_minutes: 10080,
        },
        ts,
      ),
    ).toEqual([
      { key: 'primary', usedPercent: 40, windowMinutes: 300, resetsAt: null },
      { key: 'secondary', usedPercent: 10, windowMinutes: 10080, resetsAt: null },
    ])
    expect(limitsToWindows({ primary: { window_minutes: 300 } }, ts)).toEqual([])
  })

  it('newest files by mtime, .zst skipped', async () => {
    const files = await findRolloutFiles(sessions)
    expect(files.map((f) => path.relative(sessions, f))).toEqual([NEW, OLD])
    // A resumed old session (newer mtime) comes first.
    const later = new Date('2026-11-30T12:00:00Z')
    fs.utimesSync(path.join(sessions, OLD), later, later)
    expect((await findRolloutFiles(sessions))[0]).toBe(path.join(sessions, OLD))
  })

  it('tail reading drops the cut first line', async () => {
    const lines = await readTailLines(path.join(sessions, NEW), 300)
    expect(
      lines.every((l) => l === '' || l.startsWith('{"timestamp"') || l === 'this is not json'),
    ).toBe(true)
  })

  it('latest usage: newest event with limits, no conversation content', async () => {
    const usage = await latestUsage(await findRolloutFiles(sessions))
    expect(usage).toEqual({
      windows: [
        {
          key: 'primary',
          usedPercent: 14,
          windowMinutes: 300,
          resetsAt: new Date(1796058000 * 1000).toISOString(),
        },
        {
          key: 'secondary',
          usedPercent: 7,
          windowMinutes: 10080,
          resetsAt: new Date(1796500000 * 1000).toISOString(),
        },
      ],
      capturedAt: '2026-11-30T09:00:21.000Z',
      source: 'Codex · plus',
    })
    expect(JSON.stringify(usage)).not.toContain(MARKER)
    // Older file (resets_in_seconds) when the newest has no limits.
    const old = await latestUsage([path.join(sessions, OLD)])
    expect(old?.windows[0]).toMatchObject({ usedPercent: 55, resetsAt: '2026-11-29T19:10:00.000Z' })
  })
})

describe('codex-usage provider', () => {
  const run = async (codexHome: string, now = Date.parse('2026-11-30T09:10:00Z')) => {
    const ctx = fakeCtx<ReturnType<typeof configSchema.parse>, CodexUsageData>(
      configSchema.parse({ codexHome }),
    )
    const p = createCodexUsageProvider({}, '/nonexistent-home', () => now)(ctx)
    await p.start()
    await p.refresh?.()
    ctx.abort.abort()
    await p.stop()
    return ctx
  }

  it('ok from the fixture folder; nothing of the conversation in states or logs', async () => {
    const ctx = await run(home)
    expect(ctx.last()?.status).toBe('ok')
    expect(ctx.last()?.data?.windows.map((w) => w.usedPercent)).toEqual([14, 7])
    expect(ctx.last()?.updatedAt).toBe('2026-11-30T09:00:21.000Z')
    expect(JSON.stringify(ctx.states) + JSON.stringify(ctx.logs)).not.toContain(MARKER)
  })

  it('stale when older than staleAfterMin', async () => {
    const ctx = await run(home, Date.parse('2026-11-30T12:00:00Z'))
    expect(ctx.last()?.status).toBe('stale')
  })

  it('unconfigured without folder or without events', async () => {
    expect((await run(path.join(home, 'missing'))).last()).toMatchObject({ status: 'unconfigured' })
    const empty = await run(path.join(FIXTURES, 'codex-empty'))
    expect(empty.last()).toMatchObject({ status: 'unconfigured' })
    expect(empty.last()?.error).toMatch(/Noch keine Nutzungsdaten/)
  })

  it('manifest basics', () => {
    expect(configSchema.parse({})).toEqual(manifest.defaults)
    expect(configSchema.safeParse({ codexHome: 'relative' }).success).toBe(false)
    expect(configSchema.safeParse({ intervalSec: 5 }).success).toBe(false)
  })
})
