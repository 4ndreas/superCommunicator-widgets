/**
 * codex-usage provider (main process): polls the newest Codex rollout files
 * every intervalSec and on changes in sessions/ (fs.watch, recursive).
 * Reads only rate limit fields (see rollout.ts).
 */
import fs from 'node:fs'
import path from 'node:path'
import type { ProviderFactory, WidgetProvider } from '../../api'
import { Poller } from '../_shared/poll'
import { isStale } from '../_shared/usage/manifest'
import { watchFolder } from '../_shared/watch'
import type { CodexUsageConfig, CodexUsageData } from './manifest'
import { resolveCodexHome, scanSessions, type ActivityCache } from './rollout'

export function createCodexUsageProvider(
  env: Readonly<Record<string, string | undefined>> = process.env,
  home?: string,
  now: () => number = Date.now,
): ProviderFactory<CodexUsageConfig, CodexUsageData> {
  return (ctx): WidgetProvider => {
    const sessionsDir = path.join(resolveCodexHome(ctx.config.codexHome, env, home), 'sessions')
    let watching = false
    const activityCache: ActivityCache = new Map()

    const ensureWatch = (): void => {
      if (watching || ctx.signal.aborted || !fs.existsSync(sessionsDir)) return
      watching = true
      // Recursive watch (Windows, macOS; Linux since Node 20). Polling every
      // intervalSec runs anyway (Poller), so a failing watcher only costs latency.
      const w = watchFolder({
        dir: sessionsDir,
        recursive: true,
        debounceMs: 2000,
        pollMs: 0,
        signal: ctx.signal,
        onChange: () => {
          void poller.trigger()
        },
        onError: () => {
          watching = false
        },
      })
      watching = w.watching
    }

    const poller = new Poller({
      intervalMs: ctx.config.intervalSec * 1000,
      signal: ctx.signal,
      task: async () => {
        if (!fs.existsSync(sessionsDir)) {
          ctx.publish({
            status: 'unconfigured',
            data: null,
            error: `Codex-Ordner nicht gefunden: ${sessionsDir}`,
          })
          return true
        }
        ensureWatch()
        const usage = await scanSessions(sessionsDir, undefined, activityCache, now())
        if (ctx.signal.aborted) return true
        if (!usage) {
          ctx.publish({
            status: 'unconfigured',
            data: null,
            error:
              'Noch keine Nutzungsdaten von Codex gefunden (erst nach einer Antwort in Codex).',
          })
          return true
        }
        const stale = isStale(usage.capturedAt, now(), ctx.config.staleAfterMin)
        ctx.publish(
          {
            status: stale ? 'stale' : 'ok',
            data: { ...usage, sessionsDir },
            updatedAt: usage.capturedAt,
            error: null,
          },
          { staleAfterMs: (3 * ctx.config.intervalSec + 30) * 1000 },
        )
        return true
      },
      onError: (err) => {
        ctx.log('warn', `scan failed: ${err instanceof Error ? err.name : 'unknown'}`)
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
        if (action === 'refresh') await poller.trigger()
        return { ok: true }
      },
    }
  }
}

export const createProvider = createCodexUsageProvider()
