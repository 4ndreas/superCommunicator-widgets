/**
 * Tolerant parser for statusline.json (written by statusline.mjs, format 2;
 * format 1 and the raw statusline shape are accepted too). Only the fields
 * below are read; everything else is ignored.
 */
import { normalizePercent, normalizeResetsAt, type UsageWindow } from '../_shared/usage/manifest'
import { CLAUDE_WINDOWS } from './manifest'

function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

export interface StatusFile {
  windows: UsageWindow[]
  /** ISO time the windows were last delivered by Claude Code (null = never). */
  limitsAt: string | null
  /** ISO time of the last script run. */
  lastRunAt: string | null
  /** Did the last run contain rate_limits? null = unknown (old format). */
  limitsPresent: boolean | null
  model: string | null
  claudeVersion: string | null
  /** Top-level key names of the last statusline input (format check). */
  inputKeys: string[]
}

/** null = not a usable file (not an object). `fallbackTime` = file mtime. */
export function parseStatusFile(json: unknown, fallbackTime: string | null): StatusFile | null {
  const root = rec(json)
  if (!root) return null
  const limits = rec(root.rate_limits) ?? {}
  const windows: UsageWindow[] = []
  for (const { key, minutes } of CLAUDE_WINDOWS) {
    const w = rec(limits[key])
    if (!w) continue
    const usedPercent = normalizePercent(w.used_percentage)
    if (usedPercent === null) continue
    windows.push({
      key,
      usedPercent,
      windowMinutes: minutes,
      resetsAt: normalizeResetsAt(w.resets_at),
    })
  }
  const iso = (v: unknown): string | null => (typeof v === 'string' ? normalizeResetsAt(v) : null)
  const isV1 =
    root.version === 1 || (root.written_at !== undefined && root.last_run_at === undefined)
  const lastRunAt = iso(root.last_run_at) ?? iso(root.written_at) ?? fallbackTime
  const limitsAt =
    windows.length === 0 ? null : (iso(root.limits_at) ?? iso(root.written_at) ?? fallbackTime)
  const model = rec(root.model)
  const modelName =
    typeof root.model === 'string'
      ? root.model
      : typeof model?.display_name === 'string'
        ? model.display_name
        : null
  const versionField = root.claude_version ?? (isV1 ? null : root.version)
  return {
    windows,
    limitsAt,
    lastRunAt,
    limitsPresent:
      typeof root.limits_present === 'boolean' ? root.limits_present : isV1 ? true : null,
    model: modelName ? modelName.slice(0, 64) : null,
    claudeVersion: typeof versionField === 'string' ? versionField.slice(0, 32) : null,
    inputKeys: Array.isArray(root.input_keys)
      ? root.input_keys.filter((k): k is string => typeof k === 'string').slice(0, 50)
      : [],
  }
}
