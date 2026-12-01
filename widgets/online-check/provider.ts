/**
 * online-check provider (main process): checks all targets in parallel every
 * intervalSec. HTTP through ctx.fetch (own session, host limits), TCP through
 * node:net. One offline target is a result, not a widget error.
 */
import type { ProviderContext, ProviderFactory, WidgetProvider } from '../../api'
import { Poller } from '../_shared/poll'
import { checkHttp, checkTcp, type CheckOutcome } from './checks'
import {
  parseTarget,
  type CheckResult,
  type OnlineCheckConfig,
  type OnlineCheckData,
} from './manifest'

export interface OnlineCheckDeps {
  checkTcp: typeof checkTcp
}

export async function runChecks(
  ctx: Pick<ProviderContext<OnlineCheckConfig, OnlineCheckData>, 'config' | 'fetch' | 'signal'>,
  deps: OnlineCheckDeps = { checkTcp },
): Promise<CheckResult[]> {
  const timeoutMs = ctx.config.timeoutSec * 1000
  return Promise.all(
    ctx.config.targets.map(async (t): Promise<CheckResult> => {
      const target = parseTarget(t.target)
      let outcome: CheckOutcome
      if (!target) {
        outcome = { online: false, latencyMs: null, httpStatus: null, error: 'Ziel ungültig' }
      } else if (target.kind === 'http') {
        outcome = await checkHttp((u, i) => ctx.fetch(u, i), target.url, timeoutMs, ctx.signal)
      } else {
        outcome = await deps.checkTcp(target.host, target.port, timeoutMs, ctx.signal)
      }
      return { name: t.name, kind: target?.kind ?? 'tcp', ...outcome }
    }),
  )
}

export function createOnlineCheckProvider(
  deps: OnlineCheckDeps = { checkTcp },
): ProviderFactory<OnlineCheckConfig, OnlineCheckData> {
  return (ctx): WidgetProvider => {
    const empty = ctx.config.targets.length === 0
    const poller = new Poller({
      intervalMs: ctx.config.intervalSec * 1000,
      signal: ctx.signal,
      task: async () => {
        const results = await runChecks(ctx, deps)
        if (ctx.signal.aborted) return true
        ctx.publish(
          { status: 'ok', data: { results, checkedAt: new Date().toISOString() } },
          // Host marks stale if three runs in a row do not arrive.
          { staleAfterMs: (3 * ctx.config.intervalSec + ctx.config.timeoutSec) * 1000 },
        )
        return true
      },
      onError: (err) => {
        ctx.log('warn', `check failed: ${err instanceof Error ? err.message : 'unknown'}`)
      },
    })
    return {
      start() {
        if (empty) {
          ctx.publish({ status: 'unconfigured', data: null, error: 'Keine Ziele eingetragen.' })
          return
        }
        poller.start()
      },
      stop() {
        poller.stop()
      },
      refresh: () => (empty ? Promise.resolve() : poller.trigger()),
      async invoke(action) {
        if (action === 'refresh' && !empty) await poller.trigger()
        return { ok: true }
      },
    }
  }
}

export const createProvider = createOnlineCheckProvider()
