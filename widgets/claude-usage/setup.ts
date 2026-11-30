/**
 * Setup of the statusline (main process): install the script, build the
 * exact settings.json entry. The app never edits ~/.claude/settings.json
 * itself (open question F54).
 */
import fs from 'node:fs'
import path from 'node:path'
import type { ClaudeSetup } from './manifest'
import { statuslineScript } from './script'

export const SCRIPT_NAME = 'statusline.mjs'
export const DATA_NAME = 'statusline.json'

/**
 * statusLine.command for this OS. Claude Code runs it through a shell
 * (Linux/macOS: sh; Windows: Git Bash, else PowerShell, per the docs).
 * - Windows: forward slashes (Git Bash drops unquoted backslashes, docs
 *   "Windows configuration") in double quotes; single quotes if the path
 *   contains $ or a backtick (both shells would expand those). With $ or `
 *   AND ' there is no quoting that is safe in Git Bash and PowerShell alike:
 *   null, the View shows a hint instead (security review N1).
 * - Linux/macOS: single quotes, ' escaped as '\''.
 */
export function statuslineCommand(scriptPath: string, platform: NodeJS.Platform): string | null {
  if (platform === 'win32') {
    const p = scriptPath.replace(/\\/g, '/')
    if (/[$`]/.test(p)) return p.includes("'") ? null : `node '${p}'`
    return `node "${p}"`
  }
  return `node '${scriptPath.replace(/'/g, `'\\''`)}'`
}

export function settingsJson(command: string): string {
  return JSON.stringify({ statusLine: { type: 'command', command } }, null, 2)
}

export function buildSetup(dataDir: string, platform: NodeJS.Platform): ClaudeSetup {
  const scriptPath = path.join(dataDir, SCRIPT_NAME)
  const command = statuslineCommand(scriptPath, platform)
  return { scriptPath, command, settingsJson: command === null ? null : settingsJson(command) }
}

/** Writes statusline.mjs when missing or different (atomic). Returns true if written. */
export function installScript(dataDir: string): boolean {
  const file = path.join(dataDir, SCRIPT_NAME)
  const content = statuslineScript()
  try {
    if (fs.readFileSync(file, 'utf8') === content) return false
  } catch {
    /* missing: write */
  }
  const tmp = `${file}.${String(process.pid)}.tmp`
  // 0600: only this user reads or changes the script Claude Code executes.
  fs.writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(tmp, file)
  return true
}
