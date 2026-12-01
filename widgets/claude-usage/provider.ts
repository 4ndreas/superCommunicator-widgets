/**
 * claude-usage provider (main process). Installs statusline.mjs into
 * ctx.dataDir, watches statusline.json (fs.watch plus polling) and publishes
 * the raw windows; the View computes countdowns and rings itself.
 * Reads nothing from ~/.claude (no credentials, no transcripts).
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import type { ProviderFactory, WidgetProvider } from '../../api'
import { clockTime, isStale } from '../_shared/usage/manifest'
import { watchFolder } from '../_shared/watch'
import type { ClaudeUsageConfig, ClaudeUsageData, ClaudeSetup } from './manifest'
import { createClaudeAiProvider } from './claude-ai'
import { buildSetup, DATA_NAME, installScript } from './setup'
import { parseStatusFile } from './status-file'

const MAX_FILE_BYTES = 64 * 1024
export const POLL_MS = 15_000
export const STALE_CHECK_MS = 60_000

export const SETUP_HINT =
  'Noch keine Daten von Claude Code. Statusline in ~/.claude/settings.json eintragen (Anleitung unten). Prüfe: steht unten in Claude Code eine Statuszeile?'

/** File exists, the script runs, but Claude Code never delivered limits. */
export function noLimitsText(lastRunAt: string | null): string {
  const t = clockTime(lastRunAt)
  return `Statusline läuft${t ? ` (zuletzt ${t})` : ''}, aber Claude Code liefert keine Limits. Nur mit claude.ai Pro/Max-Login, erst nach der ersten Antwort einer Sitzung.`
}

/** Source by config: claude.ai web session (default) or Claude Code statusline. */
export function createClaudeUsageProvider(
  platform: NodeJS.Platform = process.platform,
  now: () => number = Date.now,
): ProviderFactory<ClaudeUsageConfig, ClaudeUsageData> {
  const statusline = createStatuslineProvider(platform, now)
  return (ctx): WidgetProvider =>
    ctx.config.source === 'claude-ai' ? createClaudeAiProvider(ctx, now) : statusline(ctx)
}

function createStatuslineProvider(
  platform: NodeJS.Platform,
  now: () => number,
): ProviderFactory<ClaudeUsageConfig, ClaudeUsageData> {
  return (ctx): WidgetProvider => {
    const file = path.join(ctx.dataDir, DATA_NAME)
    let setup: ClaudeSetup | null = null
    let lastMtime = -1
    let last: ClaudeUsageData | null = null
    let staleTimer: ReturnType<typeof setInterval> | null = null

    const publishCurrent = (): void => {
      if (!last || ctx.signal.aborted) return
      if (last.windows.length === 0) {
        ctx.publish({
          status: 'unconfigured',
          data: last,
          updatedAt: null,
          error: noLimitsText(last.lastRunAt),
        })
        return
      }
      // Old values (last run without limits, or Claude Code idle): "Stand HH:MM".
      const stale =
        last.limitsPresent === false || isStale(last.capturedAt, now(), ctx.config.staleAfterMin)
      ctx.publish(
        {
          status: stale ? 'stale' : 'ok',
          data: last,
          updatedAt: last.capturedAt,
          error: null,
        },
        // publishCurrent runs every STALE_CHECK_MS; three misses mean the provider hangs.
        { staleAfterMs: 3 * STALE_CHECK_MS },
      )
    }

    const read = async (force = false): Promise<void> => {
      if (ctx.signal.aborted) return
      let stat
      try {
        stat = await fs.stat(file)
      } catch {
        last = null
        lastMtime = -1
        ctx.publish({
          status: 'unconfigured',
          data: {
            windows: [],
            capturedAt: null,
            source: null,
            setup,
            mode: 'statusline',
            loggedIn: null,
            lastRunAt: null,
            limitsPresent: null,
            claudeVersion: null,
          },
          error: SETUP_HINT,
        })
        return
      }
      if (!force && stat.mtimeMs === lastMtime) {
        publishCurrent()
        return
      }
      lastMtime = stat.mtimeMs
      try {
        if (stat.size > MAX_FILE_BYTES) throw new Error('too large')
        const parsed = parseStatusFile(
          JSON.parse(await fs.readFile(file, 'utf8')) as unknown,
          new Date(stat.mtimeMs).toISOString(),
        )
        if (!parsed) throw new Error('invalid')
        last = {
          windows: parsed.windows,
          capturedAt: parsed.limitsAt,
          source: parsed.model,
          setup,
          lastRunAt: parsed.lastRunAt,
          limitsPresent: parsed.limitsPresent,
          claudeVersion: parsed.claudeVersion,
          mode: 'statusline',
          loggedIn: null,
        }
        publishCurrent()
      } catch {
        ctx.publish({ status: 'error', error: 'statusline.json ist nicht lesbar.' })
      }
    }

    return {
      async start() {
        setup = buildSetup(ctx.dataDir, platform)
        try {
          if (installScript(ctx.dataDir)) ctx.log('info', 'statusline script installed')
        } catch (err) {
          ctx.log('error', `statusline script: ${err instanceof Error ? err.message : 'unknown'}`)
          ctx.publish({ status: 'error', error: 'Statusline-Skript konnte nicht angelegt werden.' })
          return
        }
        await read(true)
        watchFolder({
          dir: ctx.dataDir,
          names: [DATA_NAME],
          pollMs: POLL_MS,
          signal: ctx.signal,
          onChange: () => {
            void read()
          },
        })
        staleTimer = setInterval(publishCurrent, STALE_CHECK_MS)
        ctx.signal.addEventListener(
          'abort',
          () => {
            if (staleTimer) clearInterval(staleTimer)
          },
          { once: true },
        )
      },
      stop() {
        if (staleTimer) clearInterval(staleTimer)
        staleTimer = null
      },
      refresh: () => read(true),
      async invoke(action) {
        if (action === 'refresh') await read(true)
        return { ok: true }
      },
    }
  }
}

export const createProvider = createClaudeUsageProvider()
