/**
 * Widget API, apiVersion 1. Contract between the app (superCommunicator) and
 * the widgets in this repo. Spec: superCommunicator/docs/spec/widgets.md.
 *
 * A widget consists of
 * - manifest.ts: metadata, config schema, settings fields, actions. Must be
 *   importable in the main process AND in the app UI: no Node or DOM imports,
 *   only zod.
 * - provider.ts: runs in the main process. Fetches data, executes actions.
 *   May use Node APIs and the widget's own npm dependencies.
 * - View.svelte: runs in the app UI. Shows data, calls actions. No network,
 *   no secrets, no Node.
 */
import type { ZodType } from 'zod'

export const WIDGET_API_VERSION = 1

// ---------------------------------------------------------------------------
// State (main -> UI)
// ---------------------------------------------------------------------------

export type WidgetStatus = 'loading' | 'ok' | 'stale' | 'error' | 'offline' | 'unconfigured'

export interface WidgetState<Data = unknown> {
  status: WidgetStatus
  /** JSON-serializable, max. 64 KB. Never contains secrets. */
  data: Data | null
  /** ISO time of the last successful update, null if never. */
  updatedAt: string | null
  /** Short, human readable, German, without secrets. */
  error: string | null
}

// ---------------------------------------------------------------------------
// Settings form (generic, rendered by the app)
// ---------------------------------------------------------------------------

export type FieldKind =
  'text' | 'url' | 'number' | 'boolean' | 'select' | 'secret' | 'textarea' | 'list'

export interface FieldSpec {
  /** Key in the widget config (top level). */
  key: string
  /** German label. */
  label: string
  kind: FieldKind
  help?: string
  placeholder?: string
  /** number */
  min?: number
  max?: number
  step?: number
  /** select */
  options?: readonly { value: string; label: string }[]
  /** list: an array of objects, each edited with these fields (no nested lists, no secrets). */
  itemFields?: readonly FieldSpec[]
  /** list: label for the "add" button, e.g. "Button hinzufügen". */
  addLabel?: string
  /** list: max items. */
  maxItems?: number
}

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

export interface WidgetManifest<Config = Record<string, unknown>> {
  /** Unique widget type id, e.g. "clock", "mqtt-buttons". [a-z0-9-] */
  type: string
  /** German display name. */
  name: string
  /** One German sentence for the "add widget" dialog. */
  description: string
  /** Semver of this widget. */
  version: string
  apiVersion: typeof WIDGET_API_VERSION
  /**
   * Validates the stored config (without secret values). The app parses
   * every config with it before handing it to the provider.
   */
  configSchema: ZodType<Config>
  /** Config for a newly added instance. Must pass configSchema. */
  defaults: Config
  /** Fields of the settings dialog, in display order. */
  fields: readonly FieldSpec[]
  /**
   * Keys of fields with kind "secret". The config stores nothing for them;
   * values live in the app's SecretStore and reach only the provider.
   */
  secrets?: readonly string[]
  /**
   * Actions the View may invoke, with a schema for the payload. The app
   * rejects unknown actions and invalid payloads before the provider sees them.
   */
  actions?: Readonly<Record<string, ZodType>>
  /**
   * Opt-in web session of the app (e.g. claude.ai): login once in an app
   * window with its own partition, then GET JSON with its cookies. Cookies
   * never reach the provider. See WebSessionSpec and ProviderContext.webSession.
   */
  webSession?: WebSessionSpec
  /**
   * Keys of config fields holding local file system paths. A profile import
   * resets them to '' (paths of another machine are not taken over).
   */
  pathFields?: readonly string[]
  /** Max. instances of this type in the sidebar (default unlimited). */
  maxInstances?: number
  /**
   * The View is shown in the `unconfigured` state as well (e.g. setup
   * instructions with data from the provider). Default: the app shows only
   * the error text and an "Einrichten" button.
   */
  viewWhenUnconfigured?: boolean
  /**
   * The card header shows a small refresh icon that calls the provider's
   * refresh() through the app (widgets:refresh). Views then need no own
   * "Aktualisieren" button. Default false.
   */
  manualRefresh?: boolean
  /**
   * Short text next to the title in the card header, e.g. plan or model
   * ("plus", "Opus"); null = none. Gets state.data (unknown: check the shape).
   * Pure function: no Node, no DOM, no network. Keep it under ~20 characters.
   */
  subtitle?: (data: unknown) => string | null
  /**
   * Diagnostic text for tooltips (subtitle and "Stand" chip), e.g. when the
   * source last delivered data; null = none. Pure like subtitle; may use the
   * current time.
   */
  diagnostics?: (data: unknown) => string | null
}

// ---------------------------------------------------------------------------
// Provider (main process)
// ---------------------------------------------------------------------------

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

// ---------------------------------------------------------------------------
// Web session (opt-in, e.g. claude.ai)
// ---------------------------------------------------------------------------

export interface WebSessionSpec {
  /** [a-z0-9-]; partition `persist:websession-<id>`. Types with the same id share the login. */
  id: string
  /** https origins the provider may GET from and the login window may show, e.g. https://claude.ai */
  origins: readonly string[]
  /** Page the login window opens; must be on one of the origins. */
  loginUrl: string
  /** Name of the cookie on one of the origins that marks a completed login. */
  loginCookie: string
}

/** Error codes of WebSession.fetchJson (error.code). */
export type WebSessionErrorCode =
  | 'origin'
  | 'logged-out'
  | 'blocked'
  | 'rate-limited'
  | 'http'
  | 'invalid'
  | 'timeout'
  | 'unavailable'

export interface WebSessionError extends Error {
  code: WebSessionErrorCode
}

/** Code of an error thrown by WebSession, or null for other errors. */
export function webSessionErrorCode(err: unknown): WebSessionErrorCode | null {
  const code = (err as { code?: unknown } | null)?.code
  const codes: readonly string[] = [
    'origin',
    'logged-out',
    'blocked',
    'rate-limited',
    'http',
    'invalid',
    'timeout',
    'unavailable',
  ]
  return typeof code === 'string' && codes.includes(code) ? (code as WebSessionErrorCode) : null
}

/** What the app gives a provider whose manifest declares `webSession`. */
export interface WebSession {
  /** true when the login cookie is present (its value never leaves the app). */
  isLoggedIn(): Promise<boolean>
  /**
   * Opens the app's login window (only while handling a user action, i.e.
   * inside invoke). Resolves true once logged in, false when closed.
   */
  login(): Promise<boolean>
  /** GET on a declared origin with the cookies of the partition; parsed JSON (max. 1 MB, 20 s). */
  fetchJson(url: string): Promise<unknown>
  /** Deletes all data of the partition (cookies, storage, cache). */
  logout(): Promise<void>
}

export interface PublishOptions {
  /** Milliseconds until an `ok` counts as stale (min. 1 s, max. 7 days); 0 = off. */
  staleAfterMs?: number
}

export interface ProviderContext<Config, Data> {
  /** Instance id (stable, for logs and timers). */
  readonly instanceId: string
  /** Validated config (no secret values). */
  readonly config: Config
  /** Secret value of a field listed in manifest.secrets, null if not set. */
  getSecret(key: string): Promise<string | null>
  /**
   * Publishes (partial) state; the app fills defaults and limits size.
   * `options.staleAfterMs`: deadline for the next `ok`. If it passes without
   * a new `ok`, the app sets `stale` itself (provider hangs, timers stopped).
   * The value is remembered for later publishes of this provider.
   */
  publish(state: Partial<WidgetState<Data>>, options?: PublishOptions): void
  /** fetch in the main process (Electron net.fetch, default session of widgets, no tab cookies). */
  fetch(input: string, init?: RequestInit): Promise<Response>
  /** Log without secrets; the app redacts query strings. */
  log(level: LogLevel, message: string): void
  /** Aborted when the provider stops (config change, disable, remove, quit). */
  readonly signal: AbortSignal
  /**
   * Writable folder of this widget type, `userData/widgets/<type>/`, created
   * by the app (mode 0700). Shared by all instances of the type. Never put
   * secrets there.
   */
  readonly dataDir: string
  /** Web session of manifest.webSession; null when the manifest declares none. */
  readonly webSession: WebSession | null
}

export interface WidgetProvider {
  /** Called once after creation. May start timers or connections. */
  start(): void | Promise<void>
  /** Release everything (timers, sockets). Called before config changes and on quit. */
  stop(): void | Promise<void>
  /** Manual refresh from the UI. */
  refresh?(): void | Promise<void>
  /** Execute a declared action. Payload already validated by the app. */
  invoke?(action: string, payload: unknown): Promise<unknown>
}

export type ProviderFactory<Config, Data> = (ctx: ProviderContext<Config, Data>) => WidgetProvider

// ---------------------------------------------------------------------------
// View (app UI)
// ---------------------------------------------------------------------------

/** Props of every View.svelte. */
export interface WidgetViewProps<Config, Data> {
  state: WidgetState<Data>
  /** Config without secret values. */
  config: Config
  /** Optional title set by the user. */
  title: string | null
  /** Property, not method: Views destructure it from $props(). */
  invoke: (action: string, payload?: unknown) => Promise<unknown>
}

// ---------------------------------------------------------------------------
// Registry entries (see registry.main.ts and registry.ui.ts)
// ---------------------------------------------------------------------------

/**
 * Type-erased entry of the main registry. `manifest` is `WidgetManifest<unknown>`
 * so real manifests fit without a cast (Config only appears in output
 * positions there). `createProvider` stays `never` because its context
 * parameter is contravariant; the host calls it only with a config parsed by
 * the `configSchema` of the same entry. Use `defineWidget()` to build entries:
 * it checks that manifest and provider agree on Config.
 */
export interface MainRegistryEntry {
  manifest: WidgetManifest<unknown>
  createProvider: ProviderFactory<never, unknown>
}

/** Builds a registry entry; manifest and provider must share the Config type. */
export function defineWidget<Config, Data>(
  manifest: WidgetManifest<Config>,
  createProvider: ProviderFactory<Config, Data>,
): MainRegistryEntry {
  return { manifest, createProvider }
}
