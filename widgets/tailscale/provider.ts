/**
 * tailscale provider (main process): polls `tailscale status --json` every
 * intervalSec; failures back off with jitter. No network of its own: the CLI
 * talks to the local daemon only.
 */
import type { ProviderFactory, WidgetProvider } from '../../api'
import { Poller } from '../_shared/poll'
import { defaultExec, runTailscaleStatus, tailscaleCandidates, type ExecFn } from './cli'
import type { TailscaleConfig, TailscaleData } from './manifest'
import { backendStateText, parseStatus, selectPeers } from './status'

export interface TailscaleDeps {
  exec: ExecFn
  platform: NodeJS.Platform
  env: Readonly<Record<string, string | undefined>>
  exists?: (p: string) => boolean
}

const defaultDeps: TailscaleDeps = {
  exec: defaultExec,
  platform: process.platform,
  env: process.env,
}

export function createTailscaleProvider(
  deps: TailscaleDeps = defaultDeps,
): ProviderFactory<TailscaleConfig, TailscaleData> {
  return (ctx): WidgetProvider => {
    const hosts = ctx.config.hosts.map((h) => h.name)
    const poller = new Poller({
      intervalMs: ctx.config.intervalSec * 1000,
      signal: ctx.signal,
      task: async () => {
        const candidates = tailscaleCandidates(deps.platform, deps.env, deps.exists)
        const res = await runTailscaleStatus(candidates, deps.exec, ctx.signal)
        if (ctx.signal.aborted) return true
        if (!res.ok) {
          ctx.publish({
            status: res.kind === 'missing' ? 'unconfigured' : 'error',
            error: res.message,
          })
          return false
        }
        const status = parseStatus(res.json)
        if (!status) {
          ctx.publish({ status: 'error', error: 'Ausgabe von tailscale ist nicht lesbar.' })
          return false
        }
        const data = selectPeers(status, hosts, ctx.config.showSelf)
        if (status.backendState !== 'Running') {
          ctx.publish({ status: 'offline', data, error: backendStateText(status.backendState) })
          return false
        }
        // Host marks stale if three runs in a row do not arrive (+10 s CLI time limit).
        ctx.publish(
          { status: 'ok', data },
          { staleAfterMs: (3 * ctx.config.intervalSec + 10) * 1000 },
        )
        return true
      },
      onError: (err) => {
        ctx.log('warn', `status failed: ${err instanceof Error ? err.message : 'unknown'}`)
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

export const createProvider = createTailscaleProvider()
