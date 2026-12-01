import { z } from 'zod'
import { WIDGET_API_VERSION, type WidgetManifest } from '../../api'
import { dataRecord, textField, whenText, type UsageData } from '../_shared/usage/manifest'

/** Payload of actions without data (UI calls invoke(id, 'refresh')). */
const NoPayload = z.union([z.undefined(), z.null(), z.strictObject({})])

export const SOURCES = ['claude-ai', 'statusline'] as const

export const configSchema = z.object({
  /**
   * claude-ai: usage page of claude.ai through the app's web session (opt-in,
   * unofficial, like the reference widget). statusline: Claude Code CLI.
   */
  source: z.enum(SOURCES).default('claude-ai'),
  /** claude-ai: poll interval in minutes (min. 2). */
  intervalMin: z.number().int().min(2).max(120).default(5),
  /** Data older than this shows as stale ("Stand HH:MM"). */
  staleAfterMin: z.number().int().min(1).max(1440).default(30),
})
export type ClaudeUsageConfig = z.infer<typeof configSchema>

/** What the user puts into ~/.claude/settings.json (computed in main, per OS). */
export interface ClaudeSetup {
  /** Absolute path of the generated statusline.mjs. */
  scriptPath: string
  /**
   * Value of statusLine.command, quoted for the shell Claude Code uses;
   * null when no safe quoting exists (Windows path with $ or ` and ').
   */
  command: string | null
  /** JSON fragment to merge into ~/.claude/settings.json; null like command. */
  settingsJson: string | null
}

export interface ClaudeUsageData extends UsageData {
  /** Source of the numbers (config.source). */
  mode: (typeof SOURCES)[number]
  /** claude-ai: login cookie present; null for statusline. */
  loggedIn: boolean | null
  setup: ClaudeSetup | null
  /** ISO time of the last statusline run (null = never ran). */
  lastRunAt: string | null
  /** Did the last run contain rate limits? null = unknown. */
  limitsPresent: boolean | null
  /** Claude Code version from the statusline input, if any. */
  claudeVersion: string | null
}

/** Window keys of the statusline `rate_limits` object and their length in minutes. */
export const CLAUDE_WINDOWS: readonly { key: 'five_hour' | 'seven_day'; minutes: number }[] = [
  { key: 'five_hour', minutes: 300 },
  { key: 'seven_day', minutes: 10_080 },
]

/** Header text: model (statusline) or "claude.ai"; null when unknown. */
export function claudeSubtitle(data: unknown): string | null {
  return textField(dataRecord(data), 'source')?.slice(0, 24) ?? null
}

/** Tooltip: last statusline run, limits present, Claude Code version, values time. */
export function claudeDiagnostics(data: unknown, nowMs: number = Date.now()): string | null {
  const d = dataRecord(data)
  if (!d) return null
  const parts: string[] = []
  const lastRun = whenText(textField(d, 'lastRunAt'), nowMs)
  if (d.mode === 'claude-ai') {
    parts.push(d.loggedIn === true ? 'claude.ai angemeldet' : 'claude.ai nicht angemeldet')
  } else if (lastRun) {
    parts.push(`Statusline zuletzt ${lastRun}`)
  }
  if (d.limitsPresent === false) parts.push('letzter Lauf ohne Limits')
  const version = textField(d, 'claudeVersion')
  if (version) parts.push(`Claude Code ${version}`)
  const captured = whenText(textField(d, 'capturedAt'), nowMs)
  if (captured) parts.push(`Werte von ${captured}`)
  return parts.length > 0 ? parts.join(' · ') : null
}

export const manifest: WidgetManifest<ClaudeUsageConfig> = {
  type: 'claude-usage',
  name: 'Claude-Nutzung',
  description:
    'Auslastung der Claude-Limits (5 Stunden, Woche) von claude.ai oder aus der Statusline von Claude Code.',
  version: '2.0.0',
  apiVersion: WIDGET_API_VERSION,
  configSchema,
  defaults: { source: 'claude-ai', intervalMin: 5, staleAfterMin: 30 },
  fields: [
    {
      key: 'source',
      label: 'Quelle',
      kind: 'select',
      options: [
        { value: 'claude-ai', label: 'claude.ai (Anmeldung in der App, inoffiziell)' },
        { value: 'statusline', label: 'Claude Code Statusline (nur CLI)' },
      ],
      help: 'claude.ai liest die Nutzungsseite wie das Vorbild-Widget: inoffiziell, kann jederzeit brechen und verstößt formal gegen die Nutzungsbedingungen. Die Statusline ist offiziell, liefert aber nur bei Nutzung der Claude-Code-CLI.',
    },
    {
      key: 'intervalMin',
      label: 'Intervall (Minuten, nur claude.ai)',
      kind: 'number',
      min: 2,
      max: 120,
      step: 1,
    },
    {
      key: 'staleAfterMin',
      label: 'Veraltet nach (Minuten)',
      kind: 'number',
      min: 1,
      max: 1440,
      step: 5,
      help: 'Ältere Daten zeigen "Stand HH:MM". Einrichtung: in ~/.claude/settings.json "statusLine": { "type": "command", "command": "node \\"<Pfad>/statusline.mjs\\"" }. Pfad unter Windows C:/Users/<Name>/AppData/Roaming/superCommunicator/widgets/claude-usage, unter Linux ~/.config/superCommunicator/widgets/claude-usage. Den exakten Eintrag zeigt die Karte, solange keine Werte da sind.',
    },
  ],
  actions: { refresh: NoPayload, login: NoPayload, logout: NoPayload },
  maxInstances: 1,
  viewWhenUnconfigured: true,
  manualRefresh: true,
  subtitle: claudeSubtitle,
  diagnostics: (data) => claudeDiagnostics(data),
  webSession: {
    id: 'claude-ai',
    origins: ['https://claude.ai'],
    loginUrl: 'https://claude.ai/login',
    loginCookie: 'sessionKey',
  },
}
