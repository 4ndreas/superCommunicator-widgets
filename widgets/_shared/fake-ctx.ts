/**
 * Fake ProviderContext for widget tests (no app, no Electron). Records
 * published states and logs; secrets come from a plain map (test values only).
 */
import type { LogLevel, ProviderContext, PublishOptions, WebSession, WidgetState } from '../../api'

export interface FakeCtx<Config, Data> extends ProviderContext<Config, Data> {
  readonly states: Partial<WidgetState<Data>>[]
  /** PublishOptions of each publish (same index as states). */
  readonly options: (PublishOptions | undefined)[]
  readonly logs: { level: LogLevel; message: string }[]
  readonly abort: AbortController
  last(): Partial<WidgetState<Data>> | undefined
}

export function fakeCtx<Config, Data>(
  config: Config,
  opts: {
    secrets?: Record<string, string>
    fetch?: (url: string, init?: RequestInit) => Promise<Response>
    instanceId?: string
    /** Folder for ctx.dataDir (tests pass a temp dir); default: none (''). */
    dataDir?: string
    /** Fake web session for widgets with manifest.webSession. */
    webSession?: WebSession
  } = {},
): FakeCtx<Config, Data> {
  const abort = new AbortController()
  const states: Partial<WidgetState<Data>>[] = []
  const options: (PublishOptions | undefined)[] = []
  const logs: { level: LogLevel; message: string }[] = []
  return {
    instanceId: opts.instanceId ?? 'w-test01',
    config,
    signal: abort.signal,
    dataDir: opts.dataDir ?? '',
    webSession: opts.webSession ?? null,
    abort,
    states,
    logs,
    getSecret: (key) => Promise.resolve(opts.secrets?.[key] ?? null),
    options,
    publish: (state, opts) => {
      states.push(state)
      options.push(opts)
    },
    fetch: (url, init) =>
      opts.fetch ? opts.fetch(url, init) : Promise.reject(new Error('no fetch in this test')),
    log: (level, message) => {
      logs.push({ level, message })
    },
    last: () => states.at(-1),
  }
}

/** Waits until `cond` is true (polling), fails after `ms`. */
export async function waitFor(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('waitFor: timeout')
    await new Promise((r) => setTimeout(r, 10))
  }
}
