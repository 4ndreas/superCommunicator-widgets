/**
 * Clock provider: nothing to fetch. The View computes the time itself; the
 * provider only reports `ok` so the frame shows no loading state.
 */
import type { ProviderFactory } from '../../api'
import type { ClockConfig } from './manifest'

export const createProvider: ProviderFactory<ClockConfig, null> = (ctx) => ({
  start() {
    ctx.publish({ status: 'ok', data: null, error: null })
  },
  stop() {
    /* no timers, no connections */
  },
})
