import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeCtx, waitFor } from '../_shared/fake-ctx'
import { configSchema, manifest, type ClaudeUsageData } from './manifest'
import { createClaudeUsageProvider, SETUP_HINT } from './provider'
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
  it('stores only rate limits and model, prints a short line', () => {
    installScript(dir)
    expect(runScript(fixture('statusline-input.json'))).toBe('Opus · 5h 24% · 7d 41%\n')
    const text = fs.readFileSync(path.join(dir, 'statusline.json'), 'utf8')
    const data = JSON.parse(text) as Record<string, unknown>
    expect(Object.keys(data).sort()).toEqual(['model', 'rate_limits', 'version', 'written_at'])
    expect(data.rate_limits).toEqual({
      five_hour: { used_percentage: 23.5, resets_at: 1796055600 },
      seven_day: { used_percentage: 41.2, resets_at: 1796400000 },
    })
    // No paths, no session ids, no transcript.
    expect(text).not.toContain('/home/example')
    expect(text).not.toContain('transcript')
    expect(text).not.toContain('00000000-0000')
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('without rate_limits the last file stays; broken input does not crash', () => {
    installScript(dir)
    runScript(fixture('statusline-input.json'))
    const before = fs.readFileSync(path.join(dir, 'statusline.json'), 'utf8')
    expect(runScript(fixture('statusline-no-limits.json'))).toBe('Sonnet\n')
    expect(fs.readFileSync(path.join(dir, 'statusline.json'), 'utf8')).toBe(before)
    expect(runScript('{ broken')).toBe('Claude\n')
    expect(runScript('')).toBe('Claude\n')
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
  it('reads windows, model and time tolerantly', () => {
    const d = parseStatusFile(
      {
        written_at: '2026-11-30T10:00:00.000Z',
        model: 'Opus',
        rate_limits: {
          five_hour: { used_percentage: 12, resets_at: 1796055600000 },
          seven_day: { used_percentage: '6', resets_at: '2026-12-04T10:00:00Z' },
          spend_limit: { used_percentage: 1 },
        },
      },
      null,
    )
    expect(d?.source).toBe('Opus')
    expect(d?.capturedAt).toBe('2026-11-30T10:00:00.000Z')
    expect(d?.windows).toEqual([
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
    ])
  })

  it('missing windows, garbage, raw statusline shape', () => {
    expect(
      parseStatusFile({ rate_limits: { five_hour: { used_percentage: 'x' } } }, 'T')?.windows,
    ).toEqual([])
    expect(parseStatusFile([], null)).toBeNull()
    expect(parseStatusFile('x', null)).toBeNull()
    const raw = parseStatusFile(
      JSON.parse(fixture('statusline-input.json')),
      '2026-11-30T10:00:00.000Z',
    )
    expect(raw?.windows.map((w) => w.key)).toEqual(['five_hour', 'seven_day'])
    expect(raw?.source).toBe('Opus')
  })
})

describe('claude-usage provider', () => {
  it('unconfigured with setup until the script wrote data, then ok; stale later', async () => {
    let now = Date.now()
    const ctx = fakeCtx<ReturnType<typeof configSchema.parse>, ClaudeUsageData>(
      configSchema.parse({ staleAfterMin: 30 }),
      { dataDir: dir },
    )
    const p = createClaudeUsageProvider('linux', () => now)(ctx)
    await p.start()
    expect(ctx.last()).toMatchObject({ status: 'unconfigured', error: SETUP_HINT })
    expect(ctx.last()?.data?.setup?.command).toBe(`node '${path.join(dir, 'statusline.mjs')}'`)
    expect(fs.existsSync(path.join(dir, 'statusline.mjs'))).toBe(true)

    runScript(fixture('statusline-input.json'))
    await p.refresh?.()
    await waitFor(() => ctx.last()?.status === 'ok')
    const state = ctx.last()
    expect(state?.data?.windows.map((w) => [w.key, w.usedPercent])).toEqual([
      ['five_hour', 23.5],
      ['seven_day', 41.2],
    ])
    expect(state?.data?.setup).not.toBeNull()
    expect(state?.updatedAt).toBe(state?.data?.capturedAt)

    now += 31 * 60_000
    await p.refresh?.()
    expect(ctx.last()?.status).toBe('stale')
    ctx.abort.abort()
    await p.stop()
  })

  it('picks up a new file through the watcher or polling', async () => {
    const ctx = fakeCtx<ReturnType<typeof configSchema.parse>, ClaudeUsageData>(
      configSchema.parse({}),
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
    const ctx = fakeCtx(configSchema.parse({}), { dataDir: dir })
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
