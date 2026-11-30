import { z } from 'zod'
import { WIDGET_API_VERSION, type WidgetManifest } from '../../api'
import type { UsageData } from '../_shared/usage/manifest'

/** Payload of actions without data (UI calls invoke(id, 'refresh')). */
const NoPayload = z.union([z.undefined(), z.null(), z.strictObject({})])

export const configSchema = z.object({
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
  setup: ClaudeSetup | null
}

/** Window keys of the statusline `rate_limits` object and their length in minutes. */
export const CLAUDE_WINDOWS: readonly { key: 'five_hour' | 'seven_day'; minutes: number }[] = [
  { key: 'five_hour', minutes: 300 },
  { key: 'seven_day', minutes: 10_080 },
]

export const manifest: WidgetManifest<ClaudeUsageConfig> = {
  type: 'claude-usage',
  name: 'Claude-Nutzung',
  description:
    'Auslastung der Claude-Limits (5 Stunden, Woche) aus der Statusline von Claude Code.',
  version: '1.0.0',
  apiVersion: WIDGET_API_VERSION,
  configSchema,
  defaults: { staleAfterMin: 30 },
  fields: [
    {
      key: 'staleAfterMin',
      label: 'Veraltet nach (Minuten)',
      kind: 'number',
      min: 1,
      max: 1440,
      step: 5,
      help: 'Ältere Daten zeigen "Stand HH:MM". Die Statusline schreibt nur, solange Claude Code läuft.',
    },
  ],
  actions: { refresh: NoPayload },
  maxInstances: 1,
  viewWhenUnconfigured: true,
}
