import { z } from 'zod'
import { WIDGET_API_VERSION, type WidgetManifest } from '../../api'
import { dataRecord, textField, whenText, type UsageData } from '../_shared/usage/manifest'

/** Payload of actions without data (UI calls invoke(id, 'refresh')). */
const NoPayload = z.union([z.undefined(), z.null(), z.strictObject({})])

/**
 * Empty, a local absolute path (POSIX /..., C:\... or C:/...) or ~/...
 * Rejected (security review M1): UNC and device paths (\\server, //server,
 * \\?\, \\.\): reading them could reach the network (NTLM) or devices.
 */
export function isFolderSetting(v: string): boolean {
  if (v === '') return true
  if (/^[\\/]{2}/.test(v)) return false
  return /^(\/|~([\\/]|$)|[A-Za-z]:[\\/])/.test(v)
}

export const configSchema = z.object({
  /** Codex home folder; empty = $CODEX_HOME, else ~/.codex. */
  codexHome: z
    .string()
    .trim()
    .max(1024)
    .refine(isFolderSetting, { error: 'Absoluter Pfad oder leer' })
    .default(''),
  intervalSec: z.number().int().min(10).max(3600).default(60),
  staleAfterMin: z.number().int().min(1).max(10_080).default(30),
})
export type CodexUsageConfig = z.infer<typeof configSchema>

export interface CodexUsageData extends UsageData {
  /** Folder that was searched (for hints). */
  sessionsDir: string
  /** Time (ISO) of the newest line in any session file; shows whether activity or only the limit event is old. */
  lastActivityAt: string | null
}

/** Header text: the plan from "Codex · plus" ("plus"); null when unknown. */
export function codexSubtitle(data: unknown): string | null {
  const source = textField(dataRecord(data), 'source')
  if (!source) return null
  const plan = source.replace(/^Codex\s*·?\s*/i, '').trim()
  return plan === '' ? null : plan.slice(0, 24)
}

/** Tooltip: when the session files and the limit event were last written. */
export function codexDiagnostics(data: unknown, nowMs: number = Date.now()): string | null {
  const d = dataRecord(data)
  const file = whenText(textField(d, 'lastActivityAt'), nowMs)
  const event = whenText(textField(d, 'capturedAt'), nowMs)
  const parts = [
    file ? `letzte Session-Aktivität: ${file}` : null,
    event ? `letztes Limit-Event: ${event}` : null,
  ].filter((p): p is string => p !== null)
  return parts.length > 0 ? parts.join(' · ') : null
}

export const manifest: WidgetManifest<CodexUsageConfig> = {
  type: 'codex-usage',
  name: 'Codex-Nutzung',
  description: 'Auslastung der Codex-Limits aus den lokalen Sitzungsdateien von Codex.',
  version: '1.0.0',
  apiVersion: WIDGET_API_VERSION,
  configSchema,
  defaults: { codexHome: '', intervalSec: 60, staleAfterMin: 30 },
  pathFields: ['codexHome'],
  fields: [
    {
      key: 'codexHome',
      label: 'Codex-Ordner',
      kind: 'text',
      placeholder: '~/.codex',
      help: 'Leer = $CODEX_HOME bzw. ~/.codex. Gelesen werden nur sessions/**/rollout-*.jsonl.',
    },
    {
      key: 'intervalSec',
      label: 'Intervall (Sekunden)',
      kind: 'number',
      min: 10,
      max: 3600,
      step: 10,
    },
    {
      key: 'staleAfterMin',
      label: 'Veraltet nach (Minuten)',
      kind: 'number',
      min: 1,
      max: 10_080,
      step: 5,
      help: 'Codex schreibt Werte nur während einer Sitzung; ältere zeigen "Stand HH:MM".',
    },
  ],
  actions: { refresh: NoPayload },
  maxInstances: 1,
  manualRefresh: true,
  subtitle: codexSubtitle,
  diagnostics: (data) => codexDiagnostics(data),
}
