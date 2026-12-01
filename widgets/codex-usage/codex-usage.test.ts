import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeCtx } from '../_shared/fake-ctx'
import { configSchema, isFolderSetting, manifest, type CodexUsageData } from './manifest'
import { createCodexUsageProvider } from './provider'
import {
  findRolloutFiles,
  findRolloutFilesWithTime,
  lastLineTimestamp,
  lastEventInFile,
  latestUsage,
  scanSessions,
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

  it('files ordered by the time of their last line, not mtime; .zst skipped', async () => {
    const files = await findRolloutFiles(sessions)
    expect(files.map((f) => path.relative(sessions, f))).toEqual([NEW, OLD])
    // Touching the older session (newer mtime, no new line) changes nothing.
    const later = new Date('2026-11-30T12:00:00Z')
    fs.utimesSync(path.join(sessions, OLD), later, later)
    expect((await findRolloutFiles(sessions))[0]).toBe(path.join(sessions, NEW))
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

describe('codex robustness (long sessions, big lines, parallel sessions)', () => {
  let tmp = ''
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-codex-long-'))
    fs.cpSync(path.join(FIXTURES, 'codex-longrun'), tmp, { recursive: true })
  })
  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true })
  })
  const set = (rel: string, iso: string): void => {
    const t = new Date(iso)
    fs.utimesSync(path.join(tmp, 'sessions', rel), t, t)
  }
  const OLD_DIR = path.join(
    '2026',
    '11',
    '20',
    'rollout-2026-11-20T08-00-00-00000000-0000-4000-8000-0000000000c1.jsonl',
  )
  const TODAY = path.join(
    '2026',
    '11',
    '30',
    'rollout-2026-11-30T14-00-00-00000000-0000-4000-8000-0000000000c2.jsonl',
  )

  it('a session in an old day folder with a new mtime wins (not the path date)', async () => {
    set(TODAY, '2026-11-30T14:23:05Z')
    set(OLD_DIR, '2026-11-30T15:41:05Z')
    const scan = await scanSessions(path.join(tmp, 'sessions'))
    expect(scan?.capturedAt).toBe('2026-11-30T15:41:00.000Z')
    expect(scan?.windows.map((w) => w.usedPercent)).toEqual([61, 22])
    expect(scan?.lastActivityAt).toBe('2026-11-30T15:41:00.000Z')
    expect(JSON.stringify(scan)).not.toContain(MARKER)
  })

  it('the newest event wins even if its file is not the newest by mtime', async () => {
    // E.g. a parallel session touched later without a new limit event.
    set(TODAY, '2026-11-30T16:00:00Z')
    set(OLD_DIR, '2026-11-30T15:41:05Z')
    const scan = await scanSessions(path.join(tmp, 'sessions'))
    expect(scan?.capturedAt).toBe('2026-11-30T15:41:00.000Z')
    expect(scan?.lastActivityAt).toBe('2026-11-30T15:41:00.000Z')
  })

  it('finds the last event behind more than one chunk of other lines', async () => {
    const file = path.join(tmp, 'big.jsonl')
    const event = fs.readFileSync(path.join(tmp, 'sessions', TODAY), 'utf8').split('\n')[1] ?? ''
    const filler = JSON.stringify({
      timestamp: '2026-11-30T14:24:00.000Z',
      type: 'response_item',
      payload: { type: 'function_call_output', output: `${MARKER} ${'x'.repeat(200_000)}` },
    })
    fs.writeFileSync(file, [event, filler, filler, filler, ''].join('\n'))
    const hit = await lastEventInFile(file, 16 * 1024 * 1024, 64 * 1024)
    expect(hit?.timestamp).toBe('2026-11-30T14:23:00.000Z')
    // With a too small scan limit the event is out of reach: null, no crash.
    expect(await lastEventInFile(file, 100_000, 64 * 1024)).toBeNull()
    // Event as the only line without trailing newline.
    fs.writeFileSync(file, event)
    expect((await lastEventInFile(file))?.timestamp).toBe('2026-11-30T14:23:00.000Z')
  })
})

describe('codex file choice by activity (field report: all mtimes equal)', () => {
  let tmp = ''
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-codex-same-'))
    fs.cpSync(path.join(FIXTURES, 'codex-sametime'), tmp, { recursive: true })
    // A tool touched every file at the same moment.
    const same = new Date('2026-12-01T09:06:00Z')
    for (const f of fs.readdirSync(path.join(tmp, 'sessions'), { recursive: true })) {
      const p = path.join(tmp, 'sessions', String(f))
      if (p.endsWith('.jsonl')) fs.utimesSync(p, same, same)
    }
  })
  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('finds the long session in an old folder by the time of its last line', async () => {
    const sessions = path.join(tmp, 'sessions')
    const files = await findRolloutFilesWithTime(
      sessions,
      5,
      new Map(),
      Date.parse('2026-12-01T10:00:00Z'),
    )
    expect(path.relative(sessions, files[0]?.file ?? '')).toMatch(/^2026.11.15/)
    expect(new Date(files[0]?.activity ?? 0).toISOString()).toBe('2026-11-30T15:57:01.000Z')
    const scan = await scanSessions(sessions, 5, new Map(), Date.parse('2026-12-01T10:00:00Z'))
    expect(scan?.capturedAt).toBe('2026-11-30T15:57:00.000Z')
    expect(scan?.windows.map((w) => w.usedPercent)).toEqual([77, 33])
    expect(JSON.stringify(scan)).not.toContain(MARKER)
  })

  it('reuses cached activity while mtime and size stay; drops vanished files', async () => {
    const sessions = path.join(tmp, 'sessions')
    const cache = new Map<string, { mtime: number; size: number; activity: number }>()
    await findRolloutFilesWithTime(sessions, 5, cache)
    expect(cache.size).toBe(9)
    const [first] = [...cache.keys()]
    if (!first) throw new Error('empty cache')
    cache.set(first, { ...(cache.get(first) ?? { mtime: 0, size: 0 }), activity: 42 })
    await findRolloutFilesWithTime(sessions, 5, cache)
    expect(cache.get(first)?.activity).toBe(42)
    fs.rmSync(first)
    await findRolloutFilesWithTime(sessions, 5, cache)
    expect(cache.has(first)).toBe(false)
  })

  it('files beyond the 31 newest day folders count only with a recent mtime', async () => {
    const sessions = path.join(tmp, 'sessions2')
    const mk = (day: string, ts: string): string => {
      const dir = path.join(sessions, ...day.split('/'))
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, `rollout-${day.replace(/\//g, '-')}.jsonl`)
      fs.writeFileSync(file, `{"timestamp":"${ts}","type":"session_meta","payload":{}}\n`)
      return file
    }
    for (let i = 1; i <= 35; i++)
      mk(
        `2026/10/${String(i).padStart(2, '0')}`.replace('/10/3', '/11/0'),
        `2026-11-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
      )
    const ancient = mk('2025/01/01', '2026-11-30T23:00:00.000Z')
    const now = Date.parse('2026-12-01T00:00:00Z')
    const old = new Date('2025-01-01T00:00:00Z')
    fs.utimesSync(ancient, old, old)
    let top = await findRolloutFilesWithTime(sessions, 1, new Map(), now)
    expect(top[0]?.file).not.toBe(ancient)
    const fresh = new Date('2026-11-30T23:00:00Z')
    fs.utimesSync(ancient, fresh, fresh)
    top = await findRolloutFilesWithTime(sessions, 1, new Map(), now)
    expect(top[0]?.file).toBe(ancient)
  })

  it('timestamps more than a day in the future do not win (review hint)', async () => {
    const sessions = path.join(tmp, 'sessions3', '2026', '11', '30')
    fs.mkdirSync(sessions, { recursive: true })
    const line = (ts: string, p: number): string =>
      `{"timestamp":"${ts}","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":${String(p)},"window_minutes":300}}}}\n`
    fs.writeFileSync(path.join(sessions, 'rollout-a.jsonl'), line('2027-06-01T00:00:00.000Z', 99))
    fs.writeFileSync(path.join(sessions, 'rollout-b.jsonl'), line('2026-11-30T20:00:00.000Z', 10))
    const now = Date.parse('2026-12-01T00:00:00Z')
    const root = path.join(tmp, 'sessions3')
    const scan = await scanSessions(root, 5, new Map(), now)
    expect(scan?.windows[0]?.usedPercent).toBe(10)
    expect(scan?.capturedAt).toBe('2026-11-30T20:00:00.000Z')
    const files = await findRolloutFilesWithTime(root, 5, new Map(), now)
    expect(files.every((f) => f.activity <= now + 24 * 3_600_000)).toBe(true)
    // Alone, a future event is still shown (better than nothing).
    fs.rmSync(path.join(sessions, 'rollout-b.jsonl'))
    expect((await scanSessions(root, 5, new Map(), now))?.windows[0]?.usedPercent).toBe(99)
  })

  it('timestamp prefix only: content is never parsed', () => {
    const buf = Buffer.from(
      'xx partial line\n{"timestamp":"2026-11-30T10:00:00.000Z","type":"a"}\n{"type":"b","timestamp":"2026-12-30T10:00:00.000Z"}\n',
    )
    expect(lastLineTimestamp(buf, false)).toBe(Date.parse('2026-11-30T10:00:00.000Z'))
    expect(lastLineTimestamp(Buffer.from('{"timestamp":"2026-11-30T10:00:00Z"}'), true)).toBe(
      Date.parse('2026-11-30T10:00:00Z'),
    )
    expect(lastLineTimestamp(Buffer.from('{"timestamp":"2026-11-30T10:00:00Z"}'), false)).toBeNull()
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
    // The last line is cut (being written), but its timestamp prefix counts as activity.
    expect(ctx.last()?.data?.lastActivityAt).toBe('2026-11-30T09:00:23.000Z')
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
