/**
 * Source "claude-ai" (opt-in, F17 extended 2026-12-01): the usage page of
 * claude.ai through the app's web session, like the reference widget
 * claude-usage-widget (MIT; ideas and endpoints, no code copied).
 *
 * Verified in the reference sources (main.js, src/fetch-via-window.js,
 * src/normalize-usage-limits.js, src/renderer/app.js, 2026-12-01):
 * - GET https://claude.ai/api/organizations: array; chat orgs have
 *   "chat" in `capabilities`; team org (`raven_type: "team"`) preferred; id
 *   in `uuid` (fallback `id`).
 * - GET https://claude.ai/api/organizations/<id>/usage: `five_hour` and
 *   `seven_day` with `utilization` (percent 0 to 100) and `resets_at`
 *   (passed to `new Date(...)`, so an ISO string); per model
 *   `seven_day_opus`, `seven_day_sonnet` (may be null) and a `limits` array
 *   with `kind: "weekly_scoped"`, `percent`, `resets_at`,
 *   `scope.model.display_name`.
 * Unofficial: may break any time; parsed tolerantly.
 */
import { webSessionErrorCode, type ProviderContext, type WidgetProvider } from '../../api'
import { Poller } from '../_shared/poll'
import { normalizePercent, normalizeResetsAt, type UsageWindow } from '../_shared/usage/manifest'
import type { ClaudeUsageConfig, ClaudeUsageData } from './manifest'

export const ORGS_URL = 'https://claude.ai/api/organizations'
export const usageUrl = (orgId: string): string =>
  `https://claude.ai/api/organizations/${orgId}/usage`

function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

/** Chat organisation (team first). The id goes into a URL path: strict format. */
export function pickOrganization(json: unknown): string | null {
  if (!Array.isArray(json)) return null
  const chat = json
    .map(rec)
    .filter((o): o is Record<string, unknown> => o !== null)
    .filter((o) => Array.isArray(o.capabilities) && o.capabilities.includes('chat'))
  const org = chat.find((o) => o.raven_type === 'team') ?? chat[0]
  const id = org ? (org.uuid ?? org.id) : null
  return typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id) ? id : null
}

const MODEL_FIELDS: readonly { key: string; label: string }[] = [
  { key: 'seven_day_opus', label: 'Woche Opus' },
  { key: 'seven_day_sonnet', label: 'Woche Sonnet' },
]

function windowOf(
  key: string,
  v: unknown,
  minutes: number,
  label?: string,
  percentKey = 'utilization',
): UsageWindow | null {
  const w = rec(v)
  if (!w) return null
  const usedPercent = normalizePercent(w[percentKey])
  if (usedPercent === null) return null
  return {
    key,
    usedPercent,
    windowMinutes: minutes,
    resetsAt: normalizeResetsAt(w.resets_at),
    ...(label ? { label } : {}),
  }
}

/** Windows of a /usage answer: 5 hours, week, then per-model weekly limits (max. 6). */
export function usageFromApi(json: unknown): UsageWindow[] {
  const root = rec(json)
  if (!root) return []
  const out: UsageWindow[] = []
  const five = windowOf('five_hour', root.five_hour, 300)
  const week = windowOf('seven_day', root.seven_day, 10_080)
  if (five) out.push(five)
  if (week) out.push(week)
  for (const { key, label } of MODEL_FIELDS) {
    const w = windowOf(key, root[key], 10_080, label)
    if (w) out.push(w)
  }
  if (Array.isArray(root.limits)) {
    for (const item of root.limits) {
      const l = rec(item)
      if (l?.kind !== 'weekly_scoped') continue
      const name = rec(rec(rec(l.scope)?.model))?.display_name
      if (typeof name !== 'string' || name.trim() === '') continue
      const label = `Woche ${name.trim().slice(0, 20)}`
      if (out.some((w) => w.label?.toLowerCase() === label.toLowerCase())) continue
      const key = `weekly_${name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 30)}`
      const w = windowOf(key, l, 10_080, label, 'percent')
      if (w) out.push(w)
    }
  }
  return out.slice(0, 6)
}

export const NOT_LOGGED_IN = 'Nicht bei claude.ai angemeldet.'

const base = (loggedIn: boolean): ClaudeUsageData => ({
  windows: [],
  capturedAt: null,
  source: 'claude.ai',
  mode: 'claude-ai',
  loggedIn,
  setup: null,
  lastRunAt: null,
  limitsPresent: null,
  claudeVersion: null,
})

export function createClaudeAiProvider(
  ctx: ProviderContext<ClaudeUsageConfig, ClaudeUsageData>,
  now: () => number = Date.now,
): WidgetProvider {
  const ws = ctx.webSession
  const intervalMs = ctx.config.intervalMin * 60_000
  let orgId: string | null = null
  let last: ClaudeUsageData | null = null

  const loggedOut = (error: string): void => {
    orgId = null
    ctx.publish({ status: 'unconfigured', data: base(false), updatedAt: null, error })
  }

  const poller = new Poller({
    intervalMs,
    signal: ctx.signal,
    // Backoff on errors up to 30 min (rate limits of claude.ai).
    maxBackoffMs: Math.max(intervalMs, 30 * 60_000),
    task: async () => {
      if (!ws) {
        ctx.publish({ status: 'error', error: 'Web-Sitzung der App nicht verfügbar.' })
        return false
      }
      if (!(await ws.isLoggedIn())) {
        loggedOut(NOT_LOGGED_IN)
        return true
      }
      try {
        orgId ??= pickOrganization(await ws.fetchJson(ORGS_URL))
        if (!orgId) {
          ctx.publish({
            status: 'error',
            data: base(true),
            error: 'Keine claude.ai-Organisation mit Chat gefunden.',
          })
          return false
        }
        const windows = usageFromApi(await ws.fetchJson(usageUrl(orgId)))
        if (ctx.signal.aborted) return true
        if (windows.length === 0) {
          ctx.publish({
            status: 'error',
            error: 'Antwort von claude.ai ohne Nutzungsdaten (Format geändert?).',
          })
          return false
        }
        const at = new Date(now()).toISOString()
        last = { ...base(true), windows, capturedAt: at, lastRunAt: at, limitsPresent: true }
        ctx.publish(
          { status: 'ok', data: last, updatedAt: at, error: null },
          { staleAfterMs: 3 * intervalMs + 60_000 },
        )
        return true
      } catch (err) {
        const code = webSessionErrorCode(err)
        if (code === 'logged-out') {
          loggedOut('Anmeldung bei claude.ai abgelaufen. Bitte neu anmelden.')
          return true
        }
        const text =
          code === 'blocked'
            ? 'claude.ai blockiert den Abruf (Schutzseite).'
            : code === 'rate-limited'
              ? 'claude.ai: zu viele Anfragen, später erneut.'
              : code === 'timeout'
                ? 'claude.ai antwortet nicht (Zeitüberschreitung).'
                : 'Abruf von claude.ai fehlgeschlagen.'
        // Keep the last numbers visible; the card shows the error above them.
        ctx.publish({ status: 'error', error: text, ...(last ? { data: last } : {}) })
        return false
      }
    },
    onError: (err) => {
      ctx.log('warn', `claude.ai poll failed: ${err instanceof Error ? err.name : 'unknown'}`)
    },
  })

  return {
    start() {
      poller.start()
    },
    stop() {
      poller.stop()
    },
    refresh: () => poller.trigger(),
    async invoke(action) {
      if (action === 'refresh') {
        await poller.trigger()
        return { ok: true }
      }
      if (!ws) throw new Error('Web-Sitzung der App nicht verfügbar.')
      if (action === 'login') {
        // The window stays open as long as the user needs; do not block invoke.
        ws.login()
          .then((ok) => {
            if (ok) return poller.trigger()
            return undefined
          })
          .catch((err: unknown) => {
            ctx.log('warn', `login failed: ${err instanceof Error ? err.message : 'unknown'}`)
          })
        return { started: true }
      }
      if (action === 'logout') {
        await ws.logout()
        last = null
        loggedOut(NOT_LOGGED_IN)
        return { ok: true }
      }
      throw new Error('Unbekannte Aktion.')
    },
  }
}
