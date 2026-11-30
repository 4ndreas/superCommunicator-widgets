import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { runTailscaleStatus, tailscaleCandidates, type ExecFn } from './cli'
import { configSchema, formatAgo, manifest, type TailscaleData } from './manifest'
import { createTailscaleProvider } from './provider'
import { backendStateText, parseLastSeen, parseStatus, selectPeers } from './status'
import { fakeCtx, waitFor } from '../_shared/fake-ctx'

const fixture = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'fixtures/status.json'), 'utf8'),
) as unknown

const enoent = (): Error => Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })

describe('tailscale status parser', () => {
  it('reads Self and Peers tolerantly', () => {
    const s = parseStatus(fixture)
    expect(s?.backendState).toBe('Running')
    expect(s?.self).toEqual({
      hostName: 'workstation',
      dnsName: 'workstation.example-tailnet.ts.net',
      os: 'linux',
      online: true,
      lastSeen: null,
      ips: ['100.64.0.1', 'fd7a:115c:a1e0::1'],
    })
    expect(s?.peers.map((p) => [p.hostName, p.online, p.lastSeen])).toEqual([
      ['nas', true, null],
      ['Pi-Garage', false, '2026-11-30T08:15:00.000Z'],
      ['laptop', false, null],
    ])
  })

  it('survives garbage', () => {
    expect(parseStatus(null)).toBeNull()
    expect(parseStatus([1, 2])).toBeNull()
    expect(parseStatus({})).toEqual({ backendState: 'unknown', self: null, peers: [] })
    expect(parseStatus({ BackendState: 5, Peer: 'x', Self: 'y' })).toEqual({
      backendState: 'unknown',
      self: null,
      peers: [],
    })
    expect(parseLastSeen('0001-01-01T00:00:00Z')).toBeNull()
    expect(parseLastSeen(42)).toBeNull()
  })

  it('filters by host name or DNS label, sorts online first, lists missing names', () => {
    const s = parseStatus(fixture)
    if (!s) throw new Error('fixture')
    const all = selectPeers(s, [], true)
    expect(all.peers.map((p) => p.hostName)).toEqual(['nas', 'laptop', 'Pi-Garage'])
    const some = selectPeers(s, ['pi-garage', 'LAPTOP-1', 'printer'], false)
    expect(some.peers.map((p) => p.hostName)).toEqual(['laptop', 'Pi-Garage'])
    expect(some.missing).toEqual(['printer'])
    expect(some.self).toBeNull()
  })

  it('texts and relative time', () => {
    expect(backendStateText('NeedsLogin')).toMatch(/Anmeldung/)
    expect(backendStateText('Weird')).toMatch(/Weird/)
    const now = Date.parse('2026-11-30T10:00:00Z')
    expect(formatAgo('2026-11-30T09:59:40Z', now)).toBe('gerade eben')
    expect(formatAgo('2026-11-30T09:15:00Z', now)).toBe('vor 45 Min.')
    expect(formatAgo('2026-11-30T05:00:00Z', now)).toBe('vor 5 Std.')
    expect(formatAgo('2026-11-25T10:00:00Z', now)).toBe('vor 5 Tagen')
    expect(formatAgo(null, now)).toBe('')
  })
})

describe('tailscale CLI', () => {
  it('candidates per OS (Windows: absolute paths only)', () => {
    const exists = (p: string): boolean => p.startsWith('D:')
    expect(tailscaleCandidates('linux', {})).toEqual(['tailscale'])
    expect(
      tailscaleCandidates(
        'win32',
        { ProgramW6432: 'D:\\Programme', ProgramFiles: 'E:\\x' },
        exists,
      ),
    ).toEqual(['D:\\Programme\\Tailscale\\tailscale.exe'])
    expect(tailscaleCandidates('win32', { ProgramFiles: 'relative' }, () => true)).toEqual([
      'C:\\Program Files\\Tailscale\\tailscale.exe',
    ])
    // Not installed: no bare "tailscale.exe" (would be searched in the CWD first).
    expect(tailscaleCandidates('win32', {}, () => false)).toEqual([])
    expect(tailscaleCandidates('darwin', {}, () => false)).toEqual(['tailscale'])
  })

  it('no candidates: missing', async () => {
    expect(await runTailscaleStatus([])).toMatchObject({ ok: false, kind: 'missing' })
  })

  it('fixed arguments, next candidate on ENOENT, missing when none works', async () => {
    const seen: [string, readonly string[]][] = []
    const exec: ExecFn = (file, args) => {
      seen.push([file, args])
      return file === 'second'
        ? Promise.resolve({ stdout: JSON.stringify(fixture), stderr: '' })
        : Promise.reject(enoent())
    }
    const ok = await runTailscaleStatus(['first', 'second'], exec)
    expect(ok.ok).toBe(true)
    expect(seen).toEqual([
      ['first', ['status', '--json']],
      ['second', ['status', '--json']],
    ])
    expect(await runTailscaleStatus(['first'], exec)).toMatchObject({ ok: false, kind: 'missing' })
  })

  it('daemon not running, other failures, unreadable output', async () => {
    const fail =
      (stderr: string, stdout = ''): ExecFn =>
      () =>
        Promise.reject(Object.assign(new Error('exit 1'), { code: 1, stderr, stdout }))
    expect(
      await runTailscaleStatus(
        ['t'],
        fail("failed to connect to local tailscaled; it doesn't appear to be running"),
      ),
    ).toMatchObject({ ok: false, kind: 'not-running' })
    expect(await runTailscaleStatus(['t'], fail('boom\nmore'))).toEqual({
      ok: false,
      kind: 'failed',
      message: 'tailscale: boom',
    })
    // Non-zero exit with JSON on stdout (e.g. stopped backend) is still parsed.
    expect((await runTailscaleStatus(['t'], fail('', '{"BackendState":"Stopped"}'))).ok).toBe(true)
    expect(
      await runTailscaleStatus(['t'], () => Promise.resolve({ stdout: 'not json', stderr: '' })),
    ).toMatchObject({ ok: false, kind: 'bad-output' })
  })
})

describe('tailscale provider', () => {
  const run = async (exec: ExecFn, config = configSchema.parse({})) => {
    const ctx = fakeCtx<typeof config, TailscaleData>(config)
    const p = createTailscaleProvider({ exec, platform: 'linux', env: {} })(ctx)
    await p.start()
    await waitFor(() => ctx.states.length > 0)
    ctx.abort.abort()
    await p.stop()
    return ctx.last()
  }

  it('ok with filtered data', async () => {
    const state = await run(
      () => Promise.resolve({ stdout: JSON.stringify(fixture), stderr: '' }),
      configSchema.parse({ hosts: [{ name: 'nas' }] }),
    )
    expect(state?.status).toBe('ok')
    expect(state?.data?.peers.map((p) => p.hostName)).toEqual(['nas'])
  })

  it('unconfigured when the CLI is missing, offline when stopped', async () => {
    expect(await run(() => Promise.reject(enoent()))).toEqual({
      status: 'unconfigured',
      error: 'Tailscale-CLI nicht gefunden. Ist Tailscale installiert?',
    })
    const stopped = await run(() =>
      Promise.resolve({ stdout: '{"BackendState":"Stopped","Peer":{}}', stderr: '' }),
    )
    expect(stopped).toMatchObject({ status: 'offline', error: 'Tailscale ist gestoppt.' })
  })

  it('manifest basics', () => {
    expect(configSchema.parse({})).toEqual(manifest.defaults)
    expect(Object.keys(manifest.actions ?? {})).toEqual(['refresh'])
    expect(configSchema.safeParse({ intervalSec: 9 }).success).toBe(false)
  })
})
