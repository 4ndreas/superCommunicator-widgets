import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { WebSession } from '../../api'
import { fakeCtx, waitFor } from '../_shared/fake-ctx'
import { NOT_LOGGED_IN, ORGS_URL, pickOrganization, usageFromApi, usageUrl } from './claude-ai'
import { configSchema, manifest, type ClaudeUsageData } from './manifest'
import { createClaudeUsageProvider } from './provider'

const fixture = (name: string): unknown =>
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8')) as unknown

const ORG = '00000000-0000-4000-8000-0000000000b2'

function err(code: string): Error {
  return Object.assign(new Error(code), { code })
}

/** Fake app web session: answers by URL, records calls; no cookies at all. */
function fakeSession(opts: { loggedIn?: boolean; fail?: string } = {}) {
  const calls = { login: 0, logout: 0, urls: [] as string[] }
  let loggedIn = opts.loggedIn ?? true
  const ws: WebSession = {
    isLoggedIn: () => Promise.resolve(loggedIn),
    login: () => {
      calls.login++
      loggedIn = true
      return Promise.resolve(true)
    },
    fetchJson: (url) => {
      calls.urls.push(url)
      if (opts.fail) return Promise.reject(err(opts.fail))
      if (url === ORGS_URL) return Promise.resolve(fixture('claude-ai-organizations.json'))
      if (url === usageUrl(ORG)) return Promise.resolve(fixture('claude-ai-usage.json'))
      return Promise.reject(err('http'))
    },
    logout: () => {
      calls.logout++
      loggedIn = false
      return Promise.resolve()
    },
  }
  return { ws, calls }
}

async function run(ws: WebSession) {
  const ctx = fakeCtx<ReturnType<typeof configSchema.parse>, ClaudeUsageData>(
    configSchema.parse({}),
    { webSession: ws },
  )
  const p = createClaudeUsageProvider('linux', () => Date.parse('2026-12-01T10:00:00Z'))(ctx)
  await p.start()
  await waitFor(() => ctx.states.length > 0)
  return { ctx, p }
}

describe('claude.ai mapping (fields verified in the reference widget)', () => {
  it('chat organisation, team first, strict id', () => {
    expect(pickOrganization(fixture('claude-ai-organizations.json'))).toBe(ORG)
    expect(
      pickOrganization([
        { uuid: 'a', capabilities: ['chat'] },
        { uuid: 'team-1', capabilities: ['chat'], raven_type: 'team' },
      ]),
    ).toBe('team-1')
    expect(pickOrganization([{ uuid: '../../x', capabilities: ['chat'] }])).toBeNull()
    expect(pickOrganization([{ uuid: 'a', capabilities: ['api'] }])).toBeNull()
    expect(pickOrganization({})).toBeNull()
  })

  it('usage: 5 hours, week, per model; utilization in percent, resets_at ISO', () => {
    expect(usageFromApi(fixture('claude-ai-usage.json'))).toEqual([
      {
        key: 'five_hour',
        usedPercent: 37,
        windowMinutes: 300,
        resetsAt: '2026-12-01T14:00:00.123Z',
      },
      {
        key: 'seven_day',
        usedPercent: 81,
        windowMinutes: 10080,
        resetsAt: '2026-12-05T09:00:00.000Z',
      },
      {
        key: 'seven_day_opus',
        usedPercent: 12,
        windowMinutes: 10080,
        resetsAt: '2026-12-05T09:00:00.000Z',
        label: 'Woche Opus',
      },
      {
        key: 'weekly_fable',
        usedPercent: 44,
        windowMinutes: 10080,
        resetsAt: '2026-12-05T09:00:00.000Z',
        label: 'Woche Fable',
      },
    ])
    expect(usageFromApi(null)).toEqual([])
    expect(usageFromApi({ five_hour: { utilization: 'x' } })).toEqual([])
  })
})

describe('claude-usage provider, source claude.ai', () => {
  it('default source for new instances; webSession declared', () => {
    expect(configSchema.parse({}).source).toBe('claude-ai')
    expect(manifest.defaults.source).toBe('claude-ai')
    expect(manifest.webSession).toEqual({
      id: 'claude-ai',
      origins: ['https://claude.ai'],
      loginUrl: 'https://claude.ai/login',
      loginCookie: 'sessionKey',
    })
    expect(configSchema.safeParse({ intervalMin: 1 }).success).toBe(false)
  })

  it('logged in: organisations, then usage; ok with host deadline', async () => {
    const { ws, calls } = fakeSession()
    const { ctx, p } = await run(ws)
    expect(calls.urls).toEqual([ORGS_URL, usageUrl(ORG)])
    expect(ctx.last()).toMatchObject({ status: 'ok', error: null })
    expect(ctx.last()?.data).toMatchObject({
      mode: 'claude-ai',
      loggedIn: true,
      source: 'claude.ai',
    })
    expect(ctx.last()?.data?.windows).toHaveLength(4)
    expect(ctx.options.at(-1)?.staleAfterMs).toBe(3 * 5 * 60_000 + 60_000)
    // The organisation id is cached between polls.
    await p.refresh?.()
    expect(calls.urls.filter((u) => u === ORGS_URL)).toHaveLength(1)
    ctx.abort.abort()
  })

  it('not logged in: unconfigured with login offer; login action opens the window and polls', async () => {
    const { ws, calls } = fakeSession({ loggedIn: false })
    const { ctx, p } = await run(ws)
    expect(ctx.last()).toMatchObject({ status: 'unconfigured', error: NOT_LOGGED_IN })
    expect(ctx.last()?.data?.loggedIn).toBe(false)
    expect(await p.invoke?.('login', undefined)).toEqual({ started: true })
    await waitFor(() => ctx.last()?.status === 'ok')
    expect(calls.login).toBe(1)
    expect(await p.invoke?.('logout', undefined)).toEqual({ ok: true })
    expect(calls.logout).toBe(1)
    expect(ctx.last()).toMatchObject({ status: 'unconfigured', error: NOT_LOGGED_IN })
    ctx.abort.abort()
  })

  it('expired login, Cloudflare block, rate limit', async () => {
    const expired = await run(fakeSession({ fail: 'logged-out' }).ws)
    expect(expired.ctx.last()).toMatchObject({ status: 'unconfigured' })
    expect(expired.ctx.last()?.error).toMatch(/abgelaufen/)
    expired.ctx.abort.abort()
    const blocked = await run(fakeSession({ fail: 'blocked' }).ws)
    expect(blocked.ctx.last()).toMatchObject({ status: 'error' })
    expect(blocked.ctx.last()?.error).toMatch(/blockiert/)
    blocked.ctx.abort.abort()
    const limited = await run(fakeSession({ fail: 'rate-limited' }).ws)
    expect(limited.ctx.last()?.error).toMatch(/zu viele Anfragen/)
    limited.ctx.abort.abort()
  })

  it('without the app web session: error, no crash', async () => {
    const ctx = fakeCtx<ReturnType<typeof configSchema.parse>, ClaudeUsageData>(
      configSchema.parse({}),
    )
    const p = createClaudeUsageProvider('linux')(ctx)
    await p.start()
    await waitFor(() => ctx.states.length > 0)
    expect(ctx.last()).toMatchObject({ status: 'error' })
    await expect(p.invoke?.('login', undefined)).rejects.toThrow(/nicht verfügbar/)
    ctx.abort.abort()
  })
})
