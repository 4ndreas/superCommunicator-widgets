# Widget-API (Entwurf, apiVersion 1)

Stand: 2026-11-29. Wird in M5 festgelegt. Konfidenz mittel.

```ts
// api/index.ts (Entwurf)
export type WidgetStatus = 'loading' | 'ok' | 'stale' | 'error' | 'offline' | 'unconfigured'

export interface WidgetState<Data> {
  status: WidgetStatus
  data: Data | null
  updatedAt: string | null      // ISO-Zeit
  error?: string                // ohne Secrets
}

export interface WidgetManifest<Config> {
  id: string                    // z.B. 'homeassistant'
  name: string
  version: string
  apiVersion: 1
  configSchema: ZodType<Config> // vom Host beim Start geprüft
  actions?: readonly string[]   // erlaubte invoke-Aktionen
  secrets?: readonly string[]   // Namen der secretRefs in der Config
  size: { rows: 1 | 2 | 3 | 4 } // Raster der Seitenleiste
}

export interface ProviderContext<Config, Data> {
  config: Config
  getSecret(ref: string): Promise<string | null>
  publish(state: Partial<WidgetState<Data>>): void
  fetch: typeof globalThis.fetch // vom Host bereitgestellt, im Main-Prozess
  log(level: 'debug' | 'info' | 'warn' | 'error', message: string): void
}

export interface WidgetProvider<Config, Data> {
  start(ctx: ProviderContext<Config, Data>): void | Promise<void>
  stop(): void | Promise<void>
  refresh?(): Promise<void>
  invoke?(action: string, payload: unknown): Promise<unknown>
}

// View.svelte bekommt als Props: { state: WidgetState<Data>, invoke(action, payload) }
```

## Offene Punkte
- Wie die App die Widgets findet (statische Registry `widgets/index.ts` oder Glob-Import beim Build).
- Versionsprüfung zwischen App und Widget-Repo.
- Größen-Raster der Seitenleiste (F20).
