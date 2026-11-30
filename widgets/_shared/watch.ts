/**
 * File watching for providers (main process): fs.watch on a folder with
 * debounce, plus polling as fallback (fs.watch is not reliable on network
 * drives, some Linux setups and for files replaced by rename). Stops when
 * `signal` aborts. Never throws.
 */
import fs from 'node:fs'

export interface WatchOptions {
  dir: string
  /** Also watch subfolders (Windows, macOS; Linux since Node 20). */
  recursive?: boolean
  /** Only react to these file names (watch events); empty = all. */
  names?: readonly string[]
  debounceMs?: number
  /** Fallback polling interval; 0 = none. */
  pollMs: number
  signal: AbortSignal
  onChange: () => void
  /** The watcher failed (e.g. folder deleted); polling continues. */
  onError?: () => void
}

export function watchFolder(opts: WatchOptions): { watching: boolean } {
  let watcher: fs.FSWatcher | null = null
  let debounce: ReturnType<typeof setTimeout> | null = null
  const fire = (): void => {
    if (opts.signal.aborted) return
    if (debounce) clearTimeout(debounce)
    debounce = setTimeout(() => {
      debounce = null
      if (!opts.signal.aborted) opts.onChange()
    }, opts.debounceMs ?? 200)
  }
  try {
    watcher = fs.watch(opts.dir, { recursive: opts.recursive ?? false }, (_event, name) => {
      const file = typeof name === 'string' ? (name.split(/[\\/]/).pop() ?? '') : ''
      if (!opts.names || opts.names.length === 0 || opts.names.includes(file)) fire()
    })
    watcher.on('error', () => {
      watcher?.close()
      watcher = null
      opts.onError?.()
    })
  } catch {
    watcher = null
  }
  const poll = opts.pollMs > 0 ? setInterval(fire, opts.pollMs) : null
  opts.signal.addEventListener(
    'abort',
    () => {
      watcher?.close()
      if (poll) clearInterval(poll)
      if (debounce) clearTimeout(debounce)
    },
    { once: true },
  )
  return { watching: watcher !== null }
}
