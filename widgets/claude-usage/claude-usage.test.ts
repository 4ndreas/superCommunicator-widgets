import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeCtx, waitFor } from '../_shared/fake-ctx'
import { configSchema, manifest, type ClaudeUsageData } from './manifest'
import { createClaudeUsageProvider, noLimitsText, SETUP_HINT } from './provider'
import { statuslineScript, STATUSLINE_SCRIPT_VERSION } from './script'
import { buildSetup, installScript, settingsJson, statuslineCommand } from './setup'
import { parseStatusFile } from './status-file'

const fixture = (name: string): string =>
  fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8')

let dir = ''
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-claude-usage-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

/** Runs the installed statusline.mjs with `input` on stdin (real Node). */
function runScript(input: string): string {
  return execFileSync(process.execPath, [path.join(dir, 'statusline.mjs')], {
    input,
    encoding: 'utf8',
  })
}

describe('statusline.mjs', () => {
  const stored = (): Record<string, unknown> =>
    JSON.parse(fs.readFileSync(path.join(dir, 'statusline.json'), 'utf8')) as Record<
      string,
      unknown
    >

  it('writes run info, limits and input key names, never values like paths or ids', () => {
    installScript(dir)
    expect(runScript(fixture('statusline-input.json'))).toBe('Opus · 5h 24% · 7d 41%\n')
    const data = stored()
    expect(Object.keys(data).sort()).toEqual([
      'claude_version',
      'input_keys',
      'last_run_at',
      'limits_at',
      'limits_present',
      'model',
      'rate_limits',
      'version',
    ])
    expect(data).toMatchObject({
      version: 2,
      model: 'Opus',
      claude_version: '2.1.300',
      limits_present: true,
      rate_limits: {
        five_hour: { used_percentage: 23.5, resets_at: 1796055600 },
        seven_day: { used_percentage: 41.2, resets_at: 1796400000 },
      },
    })
    expect(data.limits_at).toBe(data.last_run_at)
    expect(data.input_keys).toContain('rate_limits')
    const text = JSON.stringify(data)
    // Key names only: no paths, no session ids, no workspace values.
    expect(text).not.toContain('/home/example')
    expect(text).not.toContain('00000000-0000')
    expect(text).not.toContain('example-project')
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('without limits: writes every run, keeps the last known limits, says so', async () => {
    installScript(dir)
    runScript(fixture('statusline-input.json'))
    const first = stored()
    await new Promise((r) => setTimeout(r, 15))
    expect(runScript(fixture('statusline-no-limits.json'))).toBe('Sonnet · keine Limits\n')
    const second = stored()
    expect(second).toMatchObject({
      model: 'Sonnet',
      claude_version: null,
      limits_present: false,
      rate_limits: first.rate_limits,
      limits_at: first.limits_at,
    })
    expect(second.last_run_at).not.toBe(first.last_run_at)
  })

  it('a window missing in the input is taken from the file (merge per window)', () => {
    installScript(dir)
    runScript(fixture('statusline-input.json'))
    const input = JSON.parse(fixture('statusline-input.json')) as Record<string, unknown>
    input.rate_limits = { seven_day: { used_percentage: 50, resets_at: 1796400000 } }
    expect(runScript(JSON.stringify(input))).toBe('Opus · 5h ? · 7d 50%\n')
    expect(stored().rate_limits).toEqual({
      five_hour: { used_percentage: 23.5, resets_at: 1796055600 },
      seven_day: { used_percentage: 50, resets_at: 1796400000 },
    })
  })

  it('never had limits: limits_at null, empty rate_limits; broken input does not crash', () => {
    installScript(dir)
    expect(runScript(fixture('statusline-no-limits.json'))).toBe('Sonnet · keine Limits\n')
    expect(stored()).toMatchObject({ limits_present: false, limits_at: null, rate_limits: {} })
    expect(runScript('{ broken')).toBe('Claude · keine Limits\n')
    expect(runScript('')).toBe('Claude · keine Limits\n')
    expect(stored().input_keys).toEqual([])
  })

  it('reads a version 1 file as previous state', () => {
    installScript(dir)
    fs.writeFileSync(
      path.join(dir, 'statusline.json'),
      JSON.stringify({
        version: 1,
        written_at: '2026-11-30T08:00:00.000Z',
        model: 'Opus',
        rate_limits: { five_hour: { used_percentage: 5, resets_at: 1796055600 } },
      }),
    )
    runScript(fixture('statusline-no-limits.json'))
    expect(stored()).toMatchObject({
      limits_at: '2026-11-30T08:00:00.000Z',
      rate_limits: { five_hour: { used_percentage: 5, resets_at: 1796055600 } },
    })
  })

  it('carries its version and is rewritten when changed', () => {
    expect(statuslineScript()).toContain(`statusline-version: ${String(STATUSLINE_SCRIPT_VERSION)}`)
    expect(installScript(dir)).toBe(true)
    expect(installScript(dir)).toBe(false)
    fs.writeFileSync(path.join(dir, 'statusline.mjs'), '// edited')
    expect(installScript(dir)).toBe(true)
    expect(fs.readFileSync(path.join(dir, 'statusline.mjs'), 'utf8')).toBe(statuslineScript())
    if (process.platform !== 'win32') {
      expect(fs.statSync(path.join(dir, 'statusline.mjs')).mode & 0o777).toBe(0o600)
    }
  })
})

describe('settings.json entry', () => {
  it('Windows: forward slashes in double quotes; $ falls back to single quotes', () => {
    const p =
      'C:\\Users\\Anna B\\AppData\\Roaming\\superCommunicator\\widgets\\claude-usage\\statusline.mjs'
    expect(statuslineCommand(p, 'win32')).toBe(
      'node "C:/Users/Anna B/AppData/Roaming/superCommunicator/widgets/claude-usage/statusline.mjs"',
    )
    expect(statuslineCommand('C:\\Users\\a$b\\x.mjs', 'win32')).toBe("node 'C:/Users/a$b/x.mjs'")
    // $ or ` together with ': no quoting is safe in Git Bash and PowerShell (review N1).
    expect(statuslineCommand("C:\\Users\\o'n$b\\x.mjs", 'win32')).toBeNull()
    expect(statuslineCommand("C:\\Users\\o'n`b\\x.mjs", 'win32')).toBeNull()
    expect(statuslineCommand("C:\\Users\\o'neil\\x.mjs", 'win32')).toBe(
      `node "C:/Users/o'neil/x.mjs"`,
    )
    expect(buildSetup("C:\\Users\\o'n$b", 'win32')).toMatchObject({
      command: null,
      settingsJson: null,
    })
  })

  it('Linux: single quotes, quote escaped', () => {
    expect(
      statuslineCommand(
        '/home/anna/.config/superCommunicator/widgets/claude-usage/statusline.mjs',
        'linux',
      ),
    ).toBe("node '/home/anna/.config/superCommunicator/widgets/claude-usage/statusline.mjs'")
    expect(statuslineCommand("/home/o'neil/x.mjs", 'linux')).toBe("node '/home/o'\\''neil/x.mjs'")
  })

  it('JSON fragment round-trips the command', () => {
    const cmd = 'node "C:/a b/statusline.mjs"'
    expect(JSON.parse(settingsJson(cmd))).toEqual({ statusLine: { type: 'command', command: cmd } })
    const setup = buildSetup('/data/claude-usage', 'linux')
    expect(setup.scriptPath).toBe(path.join('/data/claude-usage', 'statusline.mjs'))
    expect(setup.settingsJson).toContain('"type": "command"')
  })

  it.skipIf(process.platform === 'win32')(
    'the Linux command really runs the script through sh',
    () => {
      installScript(dir)
      const { command } = buildSetup(dir, 'linux')
      if (command === null) throw new Error('no command')
      const out = execFileSync('sh', ['-c', command.replace(/^node /, `"${process.execPath}" `)], {
        input: fixture('statusline-input.json'),
        encoding: 'utf8',
      })
      expect(out).toBe('Opus · 5h 24% · 7d 41%\n')
    },
  )
})

describe('statusline.json parser', () => {
  it('format 2: windows, times, flags, version, keys', () => {
    const d = parseStatusFile(
      {
        version: 2,
        last_run_at: '2026-11-30T10:05:00.000Z',
        model: 'Opus',
        claude_version: '2.1.300',
        limits_present: false,
        limits_at: '2026-11-30T10:00:00.000Z',
        rate_limits: {
          five_hour: { used_percentage: 12, resets_at: 1796055600000 },
          seven_day: { used_percentage: '6', resets_at: '2026-12-04T10:00:00Z' },
          spend_limit: { used_percentage: 1 },
        },
        input_keys: ['model', 'rate_limits', 5],
      },
      null,
    )
    expect(d).toEqual({
      windows: [
        {
          key: 'five_hour',
          usedPercent: 12,
          windowMinutes: 300,
          resetsAt: new Date(1796055600000).toISOString(),
        },
        {
          key: 'seven_day',
          usedPercent: 6,
          windowMinutes: 10080,
          resetsAt: '2026-12-04T10:00:00.000Z',
        },
      ],
      limitsAt: '2026-11-30T10:00:00.000Z',
      lastRunAt: '2026-11-30T10:05:00.000Z',
      limitsPresent: false,
      model: 'Opus',
      claudeVersion: '2.1.300',
      inputKeys: ['model', 'rate_limits'],
    })
  })

  it('format 1, raw statusline shape, garbage', () => {
    const v1 = parseStatusFile(
      {
        version: 1,
        written_at: '2026-11-30T09:00:00.000Z',
        model: 'Opus',
        rate_limits: { five_hour: { used_percentage: 3, resets_at: 1796055600 } },
      },
      null,
    )
    expect(v1).toMatchObject({
      limitsAt: '2026-11-30T09:00:00.000Z',
      lastRunAt: '2026-11-30T09:00:00.000Z',
      limitsPresent: true,
      claudeVersion: null,
    })
    expect(
      parseStatusFile({ rate_limits: { five_hour: { used_percentage: 'x' } } }, 'T'),
    ).toMatchObject({
      windows: [],
      limitsAt: null,
    })
    expect(parseStatusFile([], null)).toBeNull()
    expect(parseStatusFile('x', null)).toBeNull()
    const raw = parseStatusFile(
      JSON.parse(fixture('statusline-input.json')),
      '2026-11-30T10:00:00.000Z',
    )
    expect(raw?.windows.map((w) => w.key)).toEqual(['five_hour', 'seven_day'])
    expect(raw?.model).toBe('Opus')
  })
})

describe('claude-usage provider', () => {
  const start = async (now: () => number = Date.now) => {
    const ctx = fakeCtx<ReturnType<typeof configSchema.parse>, ClaudeUsageData>(
      configSchema.parse({ source: 'statusline', staleAfterMin: 30 }),
      { dataDir: dir },
    )
    const p = createClaudeUsageProvider('linux', now)(ctx)
    await p.start()
    return { ctx, p }
  }

  it('no file: setup with hint; limits: ok; run without limits: stale; age: stale', async () => {
    let now = Date.now()
    const { ctx, p } = await start(() => now)
    expect(ctx.last()).toMatchObject({ status: 'unconfigured', error: SETUP_HINT })
    expect(SETUP_HINT).toMatch(/Statuszeile/)
    expect(ctx.last()?.data?.setup?.command).toBe(`node '${path.join(dir, 'statusline.mjs')}'`)
    expect(fs.existsSync(path.join(dir, 'statusline.mjs'))).toBe(true)

    runScript(fixture('statusline-input.json'))
    await p.refresh?.()
    const ok = ctx.last()
    expect(ok?.status).toBe('ok')
    expect(ok?.data?.windows.map((w) => [w.key, w.usedPercent])).toEqual([
      ['five_hour', 23.5],
      ['seven_day', 41.2],
    ])
    expect(ok?.data).toMatchObject({
      limitsPresent: true,
      claudeVersion: '2.1.300',
      source: 'Opus',
    })
    expect(ok?.updatedAt).toBe(ok?.data?.capturedAt)

    // Next run without limits: old values stay, shown as "Stand HH:MM".
    runScript(fixture('statusline-no-limits.json'))
    await p.refresh?.()
    expect(ctx.last()).toMatchObject({ status: 'stale', updatedAt: ok?.data?.capturedAt })
    expect(ctx.last()?.data?.windows).toHaveLength(2)
    expect(ctx.last()?.data?.limitsPresent).toBe(false)

    runScript(fixture('statusline-input.json'))
    await p.refresh?.()
    expect(ctx.last()?.status).toBe('ok')
    now += 31 * 60_000
    await p.refresh?.()
    expect(ctx.last()?.status).toBe('stale')
    ctx.abort.abort()
    await p.stop()
  })

  it('script runs, but never any limits: unconfigured with a clear message', async () => {
    const { ctx, p } = await start()
    runScript(fixture('statusline-no-limits.json'))
    await p.refresh?.()
    const s = ctx.last()
    expect(s?.status).toBe('unconfigured')
    expect(s?.error).toBe(noLimitsText(s?.data?.lastRunAt ?? null))
    expect(s?.error).toMatch(
      /^Statusline läuft \(zuletzt \d\d:\d\d\), aber Claude Code liefert keine Limits\. Nur mit claude\.ai Pro\/Max-Login/,
    )
    expect(s?.data?.setup).not.toBeNull()
    ctx.abort.abort()
    await p.stop()
  })

  it('picks up a new file through the watcher or polling', async () => {
    const ctx = fakeCtx<ReturnType<typeof configSchema.parse>, ClaudeUsageData>(
      configSchema.parse({ source: 'statusline' }),
      { dataDir: dir },
    )
    const p = createClaudeUsageProvider('linux')(ctx)
    await p.start()
    runScript(fixture('statusline-input.json'))
    await waitFor(() => ctx.last()?.status === 'ok', 20_000)
    ctx.abort.abort()
    await p.stop()
  }, 25_000)

  it('broken statusline.json gives error', async () => {
    fs.writeFileSync(path.join(dir, 'statusline.json'), '{ nope')
    const ctx = fakeCtx(configSchema.parse({ source: 'statusline' }), { dataDir: dir })
    const p = createClaudeUsageProvider('linux')(ctx)
    await p.start()
    expect(ctx.last()).toMatchObject({
      status: 'error',
      error: 'statusline.json ist nicht lesbar.',
    })
    ctx.abort.abort()
  })

  it('manifest basics', () => {
    expect(configSchema.parse({})).toEqual(manifest.defaults)
    expect(manifest.viewWhenUnconfigured).toBe(true)
    expect(manifest.secrets ?? []).toEqual([])
    expect(configSchema.safeParse({ staleAfterMin: 0 }).success).toBe(false)
  })
})
