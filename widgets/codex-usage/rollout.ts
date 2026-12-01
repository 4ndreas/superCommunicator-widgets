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

/** Chunk size when reading a file backwards. */
export const CHUNK_BYTES = 256 * 1024
/** Max. bytes read from the end of one file while looking for the last event. */
export const MAX_SCAN_BYTES = 16 * 1024 * 1024
/** Kept for readTailLines (tests, diagnostics). */
export const TAIL_BYTES = CHUNK_BYTES
export const MAX_FILES = 5
/** Day folders whose files are always candidates (newest first). */
export const MAX_DAY_DIRS = 31
/** Older files count when their mtime is within this period. */
export const RECENT_MS = 31 * 24 * 60 * 60 * 1000
/** Upper bound of day folders walked at all (bounded IO). */
export const MAX_DAY_DIRS_WALKED = 400
/** Upper bound of files whose tail is read for the activity time. */
export const MAX_CANDIDATES = 150
/** Bytes read from the end of a file to find the time of its last line. */
export const ACTIVITY_TAIL_BYTES = 64 * 1024
/** Timestamps further in the future than this do not count (clock skew, corrupt lines). */
export const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000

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

export interface RolloutFile {
  file: string
  /** Modification time in ms (diagnostics only: tools can touch all files at once). */
  mtime: number
  size: number
  /** Time (ms) of the last line that starts within the file tail; mtime if none found. */
  activity: number
}

/** Activity time per file, valid while mtime and size are unchanged. */
export type ActivityCache = Map<string, { mtime: number; size: number; activity: number }>

const TIMESTAMP_PREFIX = /^\{\s*"timestamp"\s*:\s*"([^"\\]{10,40})"/

/**
 * Time of the last line in `buf` whose START lies in the buffer. Only the
 * `timestamp` prefix of a line is matched (rollout lines start with it); the
 * rest of the line, i.e. any content, is never parsed. `fromStart`: the
 * buffer begins at offset 0, so its first byte starts a line.
 */
export function lastLineTimestamp(buf: Buffer, fromStart: boolean): number | null {
  for (let i = buf.length - 1; i >= -1; i--) {
    if (i >= 0 && buf[i] !== 0x0a) continue
    if (i === -1 && !fromStart) break
    const head = buf.subarray(i + 1, Math.min(buf.length, i + 1 + 96)).toString('utf8')
    const m = TIMESTAMP_PREFIX.exec(head)
    if (m?.[1]) {
      const t = Date.parse(m[1])
      if (!Number.isNaN(t)) return t
    }
  }
  return null
}

async function readActivity(file: string, size: number, tail: number): Promise<number | null> {
  const handle = await fs.open(file, 'r')
  try {
    const start = Math.max(0, size - tail)
    const buf = Buffer.alloc(size - start)
    await handle.read(buf, 0, buf.length, start)
    return lastLineTimestamp(buf, start === 0)
  } finally {
    await handle.close()
  }
}

async function statFiles(
  files: string[],
): Promise<{ file: string; mtime: number; size: number }[]> {
  const out = await Promise.all(
    files.map(async (file) => {
      try {
        const st = await fs.stat(file)
        return { file, mtime: st.mtimeMs, size: st.size }
      } catch {
        return null
      }
    }),
  )
  return out.filter((s): s is { file: string; mtime: number; size: number } => s !== null)
}

/**
 * Rollout files ordered by their last activity (time of the last line), not by
 * mtime or path: Codex puts a session into the folder of its START day and
 * keeps appending while it runs or is resumed, and other tools (backup,
 * indexer, sync) may touch all files at once so that mtime says nothing.
 *
 * Candidates: all files of the newest MAX_DAY_DIRS day folders plus files of
 * older folders with an mtime within RECENT_MS, plus files directly in
 * sessions/; at most MAX_CANDIDATES (newest mtime first). For each candidate
 * only the last ACTIVITY_TAIL_BYTES are read (cached while mtime and size stay).
 * Compressed cold files (*.jsonl.zst) are skipped.
 */
export async function findRolloutFilesWithTime(
  sessionsDir: string,
  maxFiles: number = MAX_FILES,
  cache: ActivityCache = new Map(),
  now: number = Date.now(),
): Promise<RolloutFile[]> {
  const recent: string[] = await rolloutsIn(sessionsDir)
  const older: string[] = []
  let days = 0
  outer: for (const y of await subdirsDesc(sessionsDir)) {
    for (const m of await subdirsDesc(path.join(sessionsDir, y))) {
      for (const d of await subdirsDesc(path.join(sessionsDir, y, m))) {
        const files = await rolloutsIn(path.join(sessionsDir, y, m, d))
        if (days < MAX_DAY_DIRS) recent.push(...files)
        else older.push(...files)
        if (++days >= MAX_DAY_DIRS_WALKED) break outer
      }
    }
  }
  const stats = [
    ...(await statFiles(recent)),
    ...(await statFiles(older)).filter((s) => now - s.mtime <= RECENT_MS),
  ]
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, MAX_CANDIDATES)
  const seen = new Set<string>()
  const withActivity: RolloutFile[] = []
  for (const s of stats) {
    seen.add(s.file)
    const cached = cache.get(s.file)
    let activity: number
    if (cached?.mtime === s.mtime && cached.size === s.size) {
      activity = cached.activity
    } else {
      let t: number | null
      try {
        t = await readActivity(s.file, s.size, ACTIVITY_TAIL_BYTES)
      } catch {
        t = null
      }
      // A line from the future (wrong clock, corrupt file) must not win the ranking.
      activity = t !== null && t <= now + FUTURE_TOLERANCE_MS ? t : Math.min(s.mtime, now)
      cache.set(s.file, { mtime: s.mtime, size: s.size, activity })
    }
    withActivity.push({ ...s, activity })
  }
  for (const key of cache.keys()) if (!seen.has(key)) cache.delete(key)
  return withActivity.sort((a, b) => b.activity - a.activity).slice(0, maxFiles)
}

/** Paths only (see findRolloutFilesWithTime). */
export async function findRolloutFiles(
  sessionsDir: string,
  maxFiles: number = MAX_FILES,
  cache?: ActivityCache,
  now?: number,
): Promise<string[]> {
  return (await findRolloutFilesWithTime(sessionsDir, maxFiles, cache, now)).map((f) => f.file)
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

/**
 * Last usable token_count event of one file, read backwards in chunks of
 * CHUNK_BYTES up to MAX_SCAN_BYTES (big tool outputs between two events do
 * not hide the last one). Lines are parsed one by one from the end and
 * dropped unless they are token_count events (see tokenCountLimits).
 */
export async function lastEventInFile(
  file: string,
  maxScan: number = MAX_SCAN_BYTES,
  chunk: number = CHUNK_BYTES,
): Promise<{ windows: UsageWindow[]; timestamp: string | null; plan: string | null } | null> {
  const handle = await fs.open(file, 'r')
  try {
    const { size } = await handle.stat()
    let end = size
    let carry = Buffer.alloc(0)
    const stop = Math.max(0, size - maxScan)
    while (end > stop) {
      const start = Math.max(stop, end - chunk)
      const buf = Buffer.alloc(end - start)
      await handle.read(buf, 0, buf.length, start)
      const data = Buffer.concat([buf, carry])
      let lineEnd = data.length
      // Walk complete lines from the back; the part before the first \n stays as carry.
      for (let i = data.length - 1; i >= 0; i--) {
        if (data[i] !== 0x0a) continue
        const hit = parseHit(data.subarray(i + 1, lineEnd))
        if (hit) return hit
        lineEnd = i
      }
      carry = data.subarray(0, lineEnd)
      end = start
      if (start === 0) {
        // First line of the file.
        return parseHit(carry)
      }
    }
    return null
  } finally {
    await handle.close()
  }
}

function parseHit(
  bytes: Buffer,
): { windows: UsageWindow[]; timestamp: string | null; plan: string | null } | null {
  if (bytes.length === 0) return null
  const hit = tokenCountLimits(bytes.toString('utf8'))
  if (!hit) return null
  const windows = limitsToWindows(hit.rateLimits, hit.timestamp)
  if (windows.length === 0) return null
  const plan = typeof hit.rateLimits.plan_type === 'string' ? hit.rateLimits.plan_type : null
  return { windows, timestamp: hit.timestamp, plan }
}

export interface CodexUsageScan extends UsageData {
  /** Time (ISO) of the newest line in any session file: diagnostics, activity vs. event age. */
  lastActivityAt: string | null
}

/**
 * Newest token_count event with limits across the given files: every file
 * is scanned (backwards, stops at its last event) and the event with the
 * newest line timestamp wins, so two parallel sessions or a resumed old
 * session cannot hide the latest values.
 */
export async function latestUsage(
  files: readonly string[],
  now: number = Date.now(),
): Promise<UsageData | null> {
  // Events dated more than a day ahead rank below all others (still used if alone).
  const rank = (ts: string | null): number => {
    const t = ts ? Date.parse(ts) : Number.NaN
    if (Number.isNaN(t)) return Number.NEGATIVE_INFINITY
    return t > now + FUTURE_TOLERANCE_MS ? Number.MIN_SAFE_INTEGER : t
  }
  let best: { windows: UsageWindow[]; timestamp: string | null; plan: string | null } | null = null
  for (const file of files) {
    let hit
    try {
      hit = await lastEventInFile(file)
    } catch {
      continue
    }
    if (!hit) continue
    if (!best || rank(hit.timestamp) > rank(best.timestamp)) best = hit
  }
  if (!best) return null
  return {
    windows: best.windows,
    capturedAt: best.timestamp,
    source: best.plan ? `Codex · ${best.plan.slice(0, 24)}` : 'Codex',
  }
}

/** latestUsage over the most recently active files of a sessions folder, plus diagnostics. */
export async function scanSessions(
  sessionsDir: string,
  maxFiles: number = MAX_FILES,
  cache?: ActivityCache,
  now?: number,
): Promise<CodexUsageScan | null> {
  const files = await findRolloutFilesWithTime(sessionsDir, maxFiles, cache, now)
  const usage = await latestUsage(
    files.map((f) => f.file),
    now ?? Date.now(),
  )
  if (!usage) return null
  const newest = files[0]
  return { ...usage, lastActivityAt: newest ? new Date(newest.activity).toISOString() : null }
}
