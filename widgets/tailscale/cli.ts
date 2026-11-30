/**
 * Runs `tailscale status --json` per execFile (fixed arguments, no shell).
 * CLI location per OS (F19):
 * - Windows: %ProgramW6432% or %ProgramFiles%\Tailscale\tailscale.exe
 *   (default path of the official installer, not verified on a machine
 *   here). No PATH fallback (see tailscaleCandidates).
 * - Linux: `tailscale` from PATH (packages install /usr/bin/tailscale).
 * - macOS: app bundle path (not verified, untested), then PATH.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export type ExecFn = (
  file: string,
  args: readonly string[],
  options: { timeout: number; maxBuffer: number; windowsHide: boolean; signal?: AbortSignal },
) => Promise<{ stdout: string; stderr: string }>

export const defaultExec: ExecFn = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(file, [...args], { ...options, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) {
        const error: Error = err
        reject(Object.assign(error, { stdout, stderr }))
        return
      }
      resolve({ stdout, stderr })
    })
  })

/**
 * Candidates in order. Windows: only absolute paths under Program Files that
 * exist; never a bare file name, because Windows resolves those in the current
 * directory first (hijacking, security review M5 N2). Linux: PATH.
 */
export function tailscaleCandidates(
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
  exists: (p: string) => boolean = fs.existsSync,
): string[] {
  if (platform === 'win32') {
    const roots = [env.ProgramW6432, env.ProgramFiles, 'C:\\Program Files'].filter(
      (r): r is string => typeof r === 'string' && path.win32.isAbsolute(r),
    )
    const files = roots.map((r) => path.win32.join(r, 'Tailscale', 'tailscale.exe'))
    return [...new Set(files)].filter((p) => exists(p))
  }
  if (platform === 'darwin') {
    const app = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'
    return [...(exists(app) ? [app] : []), 'tailscale']
  }
  return ['tailscale']
}

export type RunResult =
  | { ok: true; json: unknown }
  | { ok: false; kind: 'missing' | 'not-running' | 'failed' | 'bad-output'; message: string }

function firstLine(text: unknown): string {
  return typeof text === 'string' ? (text.trim().split(/\r?\n/)[0] ?? '').slice(0, 160) : ''
}

export async function runTailscaleStatus(
  candidates: readonly string[],
  exec: ExecFn = defaultExec,
  signal?: AbortSignal,
): Promise<RunResult> {
  for (const file of candidates) {
    let stdout: string
    try {
      ;({ stdout } = await exec(file, ['status', '--json'], {
        timeout: 10_000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        ...(signal ? { signal } : {}),
      }))
    } catch (err) {
      const e = err as { code?: unknown; stderr?: unknown; stdout?: unknown }
      if (e.code === 'ENOENT' || e.code === 'EACCES') continue
      const stderr = firstLine(e.stderr)
      // Without a running daemon the CLI exits non-zero (wording not verified).
      if (/tailscaled|daemon|not running|failed to connect/i.test(stderr)) {
        return { ok: false, kind: 'not-running', message: 'Tailscale-Dienst läuft nicht.' }
      }
      if (typeof e.stdout === 'string' && e.stdout.trim().startsWith('{')) {
        stdout = e.stdout
      } else {
        return {
          ok: false,
          kind: 'failed',
          message: stderr ? `tailscale: ${stderr}` : 'tailscale status ist fehlgeschlagen.',
        }
      }
    }
    try {
      return { ok: true, json: JSON.parse(stdout) as unknown }
    } catch {
      return { ok: false, kind: 'bad-output', message: 'Ausgabe von tailscale ist nicht lesbar.' }
    }
  }
  return {
    ok: false,
    kind: 'missing',
    message: 'Tailscale-CLI nicht gefunden. Ist Tailscale installiert?',
  }
}
