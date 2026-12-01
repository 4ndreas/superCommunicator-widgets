# Widget-API (apiVersion 1)

Stand: 2026-11-30 (M5). Quelle der Wahrheit ist `api/index.ts`; Spezifikation im App-Repo: `docs/spec/widgets.md`. Konfidenz hoch (mit vier Widgets, Unit- und E2E-Tests umgesetzt).

## Bausteine

| Teil | Datei | Läuft in | Darf |
|---|---|---|---|
| Manifest | `widgets/<typ>/manifest.ts` | Main und UI | nur `zod` und reine Funktionen, kein Node, kein DOM |
| Provider | `widgets/<typ>/provider.ts` | Main | Node, eigene npm-Pakete, `ctx.fetch`, `execFile` mit festen Argumenten |
| View | `widgets/<typ>/View.svelte` | UI | nur Props (`state`, `config`, `title`, `invoke`), CSS-Variablen der App, kein Netzwerk, keine Secrets |
| Registries | `registry.main.ts`, `registry.ui.ts` | Main bzw. UI | |

Hilfsfunktionen, die die View braucht (Formatierung, Parser), stehen im Manifest, weil nur `manifest.ts` und `*.svelte` im UI-Typecheck der App liegen (`tsconfig.web.json`). Gemeinsamer View-Code mehrerer Widgets: `widgets/_shared/usage/` (`manifest.ts` mit reinen Funktionen, `UsageRows.svelte`). Der Dateiname `manifest.ts` ist nur dem Include-Muster des UI-Typechecks geschuldet (F58). Reine Main-Hilfen liegen in `widgets/_shared/`: `watch.ts` (Ordner beobachten mit Polling als Rückfall), `poll.ts` (Intervall mit Backoff), `body.ts` (`readTextLimited`/`readJsonLimited`: Antwortkörper begrenzt lesen, Standard 1 MB; statt `res.text()`/`res.json()` verwenden).

## Manifest

```ts
interface WidgetManifest<Config> {
  type: string              // [a-z0-9-], eindeutig
  name: string              // deutsch
  description: string       // ein Satz für "Widget hinzufügen"
  version: string           // semver des Widgets
  apiVersion: 1
  configSchema: ZodType<Config>   // ohne Secrets; der Host parst jede Config damit
  defaults: Config                // muss configSchema bestehen
  fields: readonly FieldSpec[]    // Einstellungsdialog, generisch
  secrets?: readonly string[]     // Keys der Felder mit kind "secret"
  actions?: Record<string, ZodType>  // erlaubte invoke-Aktionen mit Payload-Schema
  maxInstances?: number
  viewWhenUnconfigured?: boolean  // View auch im Zustand unconfigured zeigen (Einrichtungsanleitung)
  pathFields?: readonly string[]  // Config-Felder mit lokalen Pfaden; Profil-Import setzt sie auf ''
  webSession?: { id, origins, loginUrl, loginCookie }  // Opt-in Web-Sitzung der App (z.B. claude.ai)
  manualRefresh?: boolean         // Refresh-Symbol im Kartenkopf (widgets:refresh), keine eigenen Knöpfe in der View
  subtitle?: (data: unknown) => string | null     // kurzer Text neben dem Titel, z.B. "plus", "Opus"
  diagnostics?: (data: unknown) => string | null  // Tooltip an Untertitel und "Stand"-Chip
}
```

### Kartenkopf und Höhe

Die App zeichnet den Rahmen jeder Karte: eine Kopfzeile mit Griff, Titel, `subtitle`, Zustands-Chip, Refresh-Symbol (`manualRefresh`) und Menü. Views zeigen nur Daten und halten die Höhe klein:

| Regel | Grund |
|---|---|
| keine eigenen "Aktualisieren"-Knöpfe, stattdessen `manualRefresh: true` | der Kopf übernimmt, spart eine Zeile |
| Quelle, Plan oder Modell über `subtitle`, Diagnose über `diagnostics` | keine Info- oder Diagnosezeilen in der View |
| eine Zeile je Eintrag, Details als Tooltip (`title`) | Spalte ist 440 px breit und fest (F20) |
| Zustände `loading`, `stale`, `error`, `offline` zeigt der Rahmen | die View zeigt sie nicht noch einmal |
| Anmelde- oder Einrichtungshinweise nur, solange sie nötig sind | danach nichts mehr davon in der Karte |

`subtitle` und `diagnostics` sind reine Funktionen im Manifest (kein Node, kein DOM, kein Netz). Sie bekommen `state.data` als `unknown` und müssen die Form selbst prüfen.

Web-Sitzung: Hat ein Manifest `webSession` und eine Aktion `logout`, bietet das Kartenmenü "Abmelden" an; die View braucht dafür keinen Knopf.

## Provider

```ts
type ProviderFactory<Config, Data> = (ctx: ProviderContext<Config, Data>) => WidgetProvider

interface ProviderContext<Config, Data> {
  instanceId: string
  config: Config                  // geprüft, ohne Secrets
  getSecret(key): Promise<string | null>   // nur Keys aus manifest.secrets
  publish(state: Partial<WidgetState<Data>>, options?: { staleAfterMs?: number }): void
  // staleAfterMs: Frist für das nächste ok, sonst setzt der Host stale (gilt weiter für spätere publish)
  fetch(url: string, init?): Promise<Response>  // nur http/https, Session persist:widgets, 15 s, credentials: 'omit' als Standard
  log(level, message): void       // Host entfernt Query-Strings und Secret-Werte
  signal: AbortSignal             // abgebrochen bei stop (Config-, Secret-, Aktivierungsänderung, Entfernen, Beenden)
  dataDir: string                 // userData/widgets/<type>/, vom Host angelegt (0700), je Typ geteilt, keine Secrets
  webSession: WebSession | null   // nur mit manifest.webSession: isLoggedIn, login (nur in invoke), fetchJson (GET), logout
}

interface WidgetProvider {
  start(): void | Promise<void>   // max. 10 s, danach gilt der Start als fehlgeschlagen
  stop(): void | Promise<void>    // max. 3 s
  refresh?(): void | Promise<void>
  invoke?(action: string, payload: unknown): Promise<unknown>  // Payload bereits geprüft
}
```

`publish`: fehlender `status` heißt `ok`; `ok` ohne `updatedAt` setzt die aktuelle Zeit und löscht `error`. `data` max. 64 KB JSON, sonst Status `error`. Der Host sendet höchstens 4 Ereignisse pro Sekunde und Instanz (das letzte gewinnt).

## View

```ts
interface WidgetViewProps<Config, Data> {
  state: WidgetState<Data>
  config: Config
  title: string | null
  invoke: (action: string, payload?: unknown) => Promise<unknown>
}
```

Hinweis Svelte 5: Die Prop `state` kollidiert mit der Rune `$state`. In Views umbenennen: `const { state: widget, invoke } = $props()`.

## Registry

```ts
// registry.main.ts
export const mainRegistry: readonly MainRegistryEntry[] = [defineWidget(manifest, createProvider)]
// registry.ui.ts
export const uiRegistry: readonly UiRegistryEntry[] = [{ manifest, View }]
```

## Änderungen an apiVersion 1 vor der ersten Veröffentlichung (2026-11-30, M5)

apiVersion bleibt 1, weil noch nichts veröffentlicht ist (Ausnahme zu Regel 8 in `AGENTS.md`, mit build-engineer abgestimmt):

| Änderung | Grund | Kompatibel |
|---|---|---|
| `MainRegistryEntry.manifest` ist `WidgetManifest<unknown>` statt `WidgetManifest<never>` | echte Manifeste ließen sich nur mit Cast eintragen (`defaults: Config` ist nicht `never`) | ja |
| neue Funktion `defineWidget(manifest, createProvider)` | prüft, dass Manifest und Provider denselben Config-Typ haben | ja (neu) |
| `WidgetViewProps.invoke` ist eine Property statt einer Methode | Views destrukturieren `invoke` aus `$props()`; als Methode meldet ESLint `unbound-method` | ja (gleiche Signatur) |
| neu `ProviderContext.dataDir` (M5 Usage) | beschreibbarer Ordner je Typ, z.B. für das Statusline-Skript von `claude-usage` | ja (neu) |
| neu `PublishOptions.staleAfterMs` (Feldbericht 2026-12-01) | Host erkennt hängende Provider und setzt `stale` | ja (optional) |
| neu `WidgetManifest.webSession`, `ProviderContext.webSession`, `webSessionErrorCode()` (2026-12-01) | Opt-in Anmeldung bei einem Webdienst in einer eigenen Partition, Abruf von JSON ohne Cookies im Provider | ja (optional) |
| neu `UsageWindow.label` (_shared, kein API) | Fensternamen pro Modell, z.B. "Woche Opus" | ja |
| neu `WidgetManifest.pathFields` (Security-Review M1) | Pfade eines anderen Rechners nicht per Profil-Import übernehmen | ja (optional) |
| neu `WidgetManifest.manualRefresh`, `subtitle`, `diagnostics` (2026-12-01, kompakte Karten) | Refresh im Kartenkopf, Plan/Modell neben dem Titel, Diagnose als Tooltip statt eigener Zeilen | ja (optional) |
| neu `WidgetManifest.viewWhenUnconfigured` (M5 Usage) | Einrichtungsanleitung in der View, solange keine Daten da sind; die App muss das Flag in der Karte auswerten (F55) | ja (optional) |

`createProvider` bleibt im Registry-Eintrag `ProviderFactory<never, unknown>`; der Host ruft ihn nur mit einer Config auf, die das `configSchema` desselben Eintrags geparst hat (ein dokumentierter Cast im WidgetHost).

## Offene Punkte

- Versionsprüfung zwischen App und Widget-Repo (heute: gleicher Build, ADR-0005 im App-Repo).
- Gemeinsame UI-Bausteine für Views (LED, Knopf) statt CSS je View.
