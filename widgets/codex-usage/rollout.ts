/**
 * Reads rate limits from Codex rollout files (main process).
 *
 * Format (openai/codex, verified 2026-11-30, see README): each line of
 * sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl is
 *   { "timestamp": "...", "type": "event_msg",
 *     "payload": { "type": "token_count", "info": ..., "rate_limits": {
 *       "primary":   { "used_percent", "window_minutes", "resets_at" },
 *       "secondary": { ... }, "plan_type", ... } } }
 * Older CLIs: `resets_in_seconds` instead of `resets_at` (up to 0.46), flat
 * `primary_used_percent` / `primary_window_minutes` (0.40).
 *
 * Privacy: only lines whose top-level `type` is "event_msg" with
 * `payload.type` "token_count" are looked at; every other line is dropped
 * right after JSON.parse. Only numeric limit fields, the line timestamp and
 * plan_type leave this module; nothing is stored or logged.
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  normalizeMinutes,
  normalizePercent,
  normalizeResetsAt,
  type UsageData,
  type UsageWindow,
} from '../_shared/usage/manifest'

export const TAIL_BYTES = 256 * 1024
export const MAX_FILES = 5
export const MAX_DAY_DIRS = 31
export const MAX_CANDIDATES = 300

function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

/** Codex home: setting (with ~ expanded), else $CODEX_HOME, else ~/.codex. */
export function resolveCodexHome(
  setting: string,
  env: Readonly<Record<string, string | undefined>>,
  home: string = os.homedir(),
): string {
  const s = setting.trim()
  if (s) return s === '~' ? home : /^~[\\/]/.test(s) ? path.join(home, s.slice(2)) : s
  const fromEnv = env.CODEX_HOME?.trim()
  if (fromEnv) return fromEnv
  return path.join(home, '.codex')
}

const isRollout = (name: string): boolean => /^rollout-.*\.jsonl$/.test(name)

async function subdirsDesc(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    return entries
      .filter((e) => e.isDirectory() && /^\d+$/.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => Number(b) - Number(a))
  } catch {
    return []
  }
}

async function rolloutsIn(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    return entries.filter((e) => e.isFile() && isRollout(e.name)).map((e) => path.join(dir, e.name))
  } catch {
    return []
  }
}

/**
 * Newest rollout files (by mtime) in sessions/YYYY/MM/DD (newest days first,
 * max. MAX_DAY_DIRS days) plus files directly in sessions/. Compressed
 * cold files (*.jsonl.zst) are skipped: they are old by definition.
 */
export async function findRolloutFiles(
  sessionsDir: string,
  maxFiles: number = MAX_FILES,
): Promise<string[]> {
  const candidates = await rolloutsIn(sessionsDir)
  let days = 0
  outer: for (const y of await subdirsDesc(sessionsDir)) {
    for (const m of await subdirsDesc(path.join(sessionsDir, y))) {
      for (const d of await subdirsDesc(path.join(sessionsDir, y, m))) {
        candidates.push(...(await rolloutsIn(path.join(sessionsDir, y, m, d))))
        if (++days >= MAX_DAY_DIRS || candidates.length >= MAX_CANDIDATES) break outer
      }
    }
  }
  const stats = await Promise.all(
    candidates.map(async (file) => {
      try {
        return { file, mtime: (await fs.stat(file)).mtimeMs }
      } catch {
        return null
      }
    }),
  )
  return stats
    .filter((s): s is { file: string; mtime: number } => s !== null)
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, maxFiles)
    .map((s) => s.file)
}

/** Last `maxBytes` of a file as complete lines (a cut first line is dropped). */
export async function readTailLines(
  file: string,
  maxBytes: number = TAIL_BYTES,
): Promise<string[]> {
  const handle = await fs.open(file, 'r')
  try {
    const { size } = await handle.stat()
    const start = Math.max(0, size - maxBytes)
    const buf = Buffer.alloc(size - start)
    await handle.read(buf, 0, buf.length, start)
    const lines = buf.toString('utf8').split('\n')
    if (start > 0) lines.shift()
    return lines
  } finally {
    await handle.close()
  }
}

export interface TokenCountLimits {
  /** ISO time of the line. */
  timestamp: string | null
  rateLimits: Record<string, unknown>
}

/**
 * The rate_limits of a token_count line, or null for every other line
 * (other types, no rate_limits, broken JSON). Nothing else is returned.
 */
export function tokenCountLimits(line: string): TokenCountLimits | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return null
  let obj: unknown
  try {
    obj = JSON.parse(trimmed)
  } catch {
    return null
  }
  const root = rec(obj)
  if (root?.type !== 'event_msg') return null
  const payload = rec(root.payload)
  if (payload?.type !== 'token_count') return null
  const rateLimits = rec(payload.rate_limits)
  if (!rateLimits) return null
  return { timestamp: normalizeResetsAt(root.timestamp), rateLimits }
}

function window(
  key: string,
  w: Record<string, unknown> | null,
  lineMs: number | null,
): UsageWindow | null {
  if (!w) return null
  const usedPercent = normalizePercent(w.used_percent)
  if (usedPercent === null) return null
  let resetsAt = normalizeResetsAt(w.resets_at)
  const inSeconds = typeof w.resets_in_seconds === 'number' ? w.resets_in_seconds : null
  if (!resetsAt && inSeconds !== null && lineMs !== null && inSeconds >= 0) {
    resetsAt = new Date(lineMs + inSeconds * 1000).toISOString()
  }
  return { key, usedPercent, windowMinutes: normalizeMinutes(w.window_minutes), resetsAt }
}

/** Windows of a rate_limits object, current and older field layouts. */
export function limitsToWindows(
  rateLimits: Record<string, unknown>,
  timestamp: string | null,
): UsageWindow[] {
  const lineMs = timestamp ? Date.parse(timestamp) : null
  const out: UsageWindow[] = []
  for (const key of ['primary', 'secondary'] as const) {
    const w = window(key, rec(rateLimits[key]), lineMs)
    if (w) {
      out.push(w)
      continue
    }
    // 0.40 layout: primary_used_percent, primary_window_minutes (no reset time).
    const flat = normalizePercent(rateLimits[`${key}_used_percent`])
    if (flat !== null) {
      out.push({
        key,
        usedPercent: flat,
        windowMinutes: normalizeMinutes(rateLimits[`${key}_window_minutes`]),
        resetsAt: null,
      })
    }
  }
  return out
}

/** Latest usage across the newest rollout files, or null when none has limits. */
export async function latestUsage(files: readonly string[]): Promise<UsageData | null> {
  for (const file of files) {
    let lines: string[]
    try {
      lines = await readTailLines(file)
    } catch {
      continue
    }
    for (let i = lines.length - 1; i >= 0; i--) {
      const hit = tokenCountLimits(lines[i] ?? '')
      if (!hit) continue
      const windows = limitsToWindows(hit.rateLimits, hit.timestamp)
      if (windows.length === 0) continue
      const plan = typeof hit.rateLimits.plan_type === 'string' ? hit.rateLimits.plan_type : null
      return {
        windows,
        capturedAt: hit.timestamp,
        source: plan ? `Codex · ${plan.slice(0, 24)}` : 'Codex',
      }
    }
  }
  return null
}
