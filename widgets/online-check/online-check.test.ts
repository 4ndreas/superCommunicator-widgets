import net from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkHttp, checkTcp, describeError } from './checks'
import { configSchema, manifest, parseTarget, type OnlineCheckData } from './manifest'
import { createOnlineCheckProvider, runChecks } from './provider'
import { fakeCtx, waitFor } from '../_shared/fake-ctx'

let server: net.Server
let openPort = 0
let closedPort = 0

beforeAll(async () => {
  server = net.createServer((s) => s.end())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  openPort = (server.address() as net.AddressInfo).port
  // A port that was just free: bind, read, close.
  const tmp = net.createServer()
  await new Promise<void>((r) => tmp.listen(0, '127.0.0.1', r))
  closedPort = (tmp.address() as net.AddressInfo).port
  await new Promise<void>((r) =>
    tmp.close(() => {
      r()
    }),
  )
})
afterAll(async () => {
  await new Promise<void>((r) =>
    server.close(() => {
      r()
    }),
  )
})

describe('parseTarget', () => {
  it('accepts http(s) URLs and host:port', () => {
    expect(parseTarget('https://grafana.local:3000/api/health?x=1')).toEqual({
      kind: 'http',
      url: 'https://grafana.local:3000/api/health?x=1',
    })
    expect(parseTarget(' NAS.local:22 ')).toEqual({ kind: 'tcp', host: 'nas.local', port: 22 })
    expect(parseTarget('192.168.1.10:1883')).toEqual({
      kind: 'tcp',
      host: '192.168.1.10',
      port: 1883,
    })
    expect(parseTarget('[fd00::1]:80')).toEqual({ kind: 'tcp', host: 'fd00::1', port: 80 })
  })

  it('rejects everything else', () => {
    for (const bad of [
      'ftp://x.test/',
      'https://user:pw@x.test/',
      'file:///etc/passwd',
      'nas.local',
      'nas.local:0',
      'nas.local:70000',
      'nas local:22',
      '[nothex]:22',
      'javascript:alert(1)',
      '',
    ]) {
      expect(parseTarget(bad), bad).toBeNull()
    }
  })

  it('schema: interval min. 10 s, timeout max. 15 s, max. 20 targets', () => {
    expect(configSchema.parse({})).toEqual(manifest.defaults)
    expect(configSchema.safeParse({ intervalSec: 5 }).success).toBe(false)
    expect(configSchema.safeParse({ timeoutSec: 30 }).success).toBe(false)
    const t = { name: 'x', target: 'a.test:1' }
    expect(configSchema.safeParse({ targets: Array(21).fill(t) }).success).toBe(false)
    expect(configSchema.safeParse({ targets: [{ name: 'x', target: 'bad' }] }).success).toBe(false)
  })
})

describe('checks', () => {
  const signal = new AbortController().signal

  it('HTTP: HEAD, fallback GET on 405, status below 500 is online', async () => {
    const methods: string[] = []
    const fetchFn = (_url: string, init: RequestInit): Promise<Response> => {
      methods.push(init.method ?? 'GET')
      return Promise.resolve(new Response(null, { status: init.method === 'HEAD' ? 405 : 401 }))
    }
    const r = await checkHttp(fetchFn, 'https://x.test/', 1000, signal)
    expect(methods).toEqual(['HEAD', 'GET'])
    expect(r).toMatchObject({ online: true, httpStatus: 401, error: null })
    expect(r.latencyMs).toBeGreaterThanOrEqual(0)
    const down = await checkHttp(
      () => Promise.resolve(new Response(null, { status: 503 })),
      'https://x.test/',
      1000,
      signal,
    )
    expect(down).toMatchObject({ online: false, httpStatus: 503 })
  })

  it('HTTP: network errors and timeouts become short German texts', async () => {
    const refused = await checkHttp(
      () => Promise.reject(new Error('net::ERR_CONNECTION_REFUSED')),
      'https://x.test/',
      1000,
      signal,
    )
    expect(refused).toEqual({
      online: false,
      latencyMs: null,
      httpStatus: null,
      error: 'Verbindung abgelehnt',
    })
    const slow = await checkHttp(
      (_u, init) =>
        new Promise((_, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason as Error)
          })
        }),
      'https://x.test/',
      50,
      signal,
    )
    expect(slow.error).toBe('Zeitüberschreitung')
    expect(describeError(Object.assign(new Error('x'), { code: 'ENOTFOUND' }))).toBe(
      'Name nicht auflösbar',
    )
  })

  it('TCP: open port online, closed port offline', async () => {
    const up = await checkTcp('127.0.0.1', openPort, 2000, signal)
    expect(up.online).toBe(true)
    expect(up.latencyMs).toBeGreaterThanOrEqual(0)
    const down = await checkTcp('127.0.0.1', closedPort, 2000, signal)
    expect(down).toMatchObject({ online: false, error: 'Verbindung abgelehnt' })
  })
})

describe('online-check provider', () => {
  it('publishes one result per target and refreshes on the action', async () => {
    let calls = 0
    const config = configSchema.parse({
      targets: [
        { name: 'Web', target: 'https://web.test/' },
        { name: 'Port', target: `127.0.0.1:${String(openPort)}` },
      ],
    })
    const ctx = fakeCtx<typeof config, OnlineCheckData>(config, {
      fetch: () => {
        calls++
        return Promise.resolve(new Response(null, { status: 200 }))
      },
    })
    const p = createOnlineCheckProvider()(ctx)
    await p.start()
    await waitFor(() => ctx.states.length > 0)
    expect(ctx.last()?.status).toBe('ok')
    expect(ctx.last()?.data?.results.map((r) => [r.name, r.kind, r.online, r.httpStatus])).toEqual([
      ['Web', 'http', true, 200],
      ['Port', 'tcp', true, null],
    ])
    // Host deadline: three missed runs (interval 60 s, timeout 5 s).
    expect(ctx.options.at(-1)?.staleAfterMs).toBe((3 * 60 + 5) * 1000)
    expect(await p.invoke?.('refresh', undefined)).toEqual({ ok: true })
    expect(calls).toBe(2)
    ctx.abort.abort()
    await p.stop()
  })

  it('no targets: unconfigured, no checks', async () => {
    const ctx = fakeCtx(configSchema.parse({}))
    const p = createOnlineCheckProvider()(ctx)
    await p.start()
    await p.refresh?.()
    expect(ctx.states).toEqual([
      { status: 'unconfigured', data: null, error: 'Keine Ziele eingetragen.' },
    ])
  })

  it('runChecks uses the injected TCP check', async () => {
    const config = configSchema.parse({ targets: [{ name: 'A', target: 'a.test:22' }] })
    const results = await runChecks(
      { config, signal: new AbortController().signal, fetch: () => Promise.reject(new Error()) },
      {
        checkTcp: (host, port) =>
          Promise.resolve({
            online: host === 'a.test' && port === 22,
            latencyMs: 1,
            httpStatus: null,
            error: null,
          }),
      },
    )
    expect(results).toEqual([
      { name: 'A', kind: 'tcp', online: true, latencyMs: 1, httpStatus: null, error: null },
    ])
  })
})
