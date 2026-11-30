/**
 * Tolerant parser for statusline.json (written by statusline.mjs). Accepts
 * the raw statusline shape as well. Only rate_limits windows and the model
 * name are read; everything else is ignored.
 */
import {
  normalizePercent,
  normalizeResetsAt,
  type UsageData,
  type UsageWindow,
} from '../_shared/usage/manifest'
import { CLAUDE_WINDOWS } from './manifest'

function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

/** null = not a usable file (not an object). `fallbackTime` = file mtime. */
export function parseStatusFile(json: unknown, fallbackTime: string | null): UsageData | null {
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
  const written = typeof root.written_at === 'string' ? normalizeResetsAt(root.written_at) : null
  const model = rec(root.model)
  const modelName =
    typeof root.model === 'string'
      ? root.model
      : typeof model?.display_name === 'string'
        ? model.display_name
        : null
  return {
    windows,
    capturedAt: written ?? fallbackTime,
    source: modelName ? modelName.slice(0, 64) : null,
  }
}
