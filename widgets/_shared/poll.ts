/**
 * Pull helper for providers (main process): runs `task` now and then every
 * `intervalMs`. A failed run (task returns false or throws) delays the next
 * run with exponential backoff plus jitter, up to `maxBackoffMs`.
 * trigger() runs immediately (coalesced while a run is in progress).
 * Stops by itself when `signal` aborts.
 */

/** base * 2^(failures-1), capped at max, with +-20 % jitter. 0 failures = base. */
export function backoffDelay(
  failures: number,
  baseMs: number,
  maxMs: number,
  random: () => number = Math.random,
): number {
  if (failures <= 0) return baseMs
  const exp = Math.min(maxMs, baseMs * 2 ** Math.min(failures - 1, 30))
  const jitter = 1 + (random() * 2 - 1) * 0.2
  return Math.max(0, Math.round(Math.min(maxMs, exp * jitter)))
}

export interface PollerOptions {
  intervalMs: number
  signal: AbortSignal
  /** true = success. Should not throw; a throw counts as failure (onError). */
  task: () => Promise<boolean>
  onError?: (err: unknown) => void
  /** Default: max(intervalMs, 10 min). */
  maxBackoffMs?: number
  random?: () => number
}

export class Poller {
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private failures = 0

  constructor(private readonly opts: PollerOptions) {
    opts.signal.addEventListener(
      'abort',
      () => {
        this.stop()
      },
      { once: true },
    )
  }

  get failureCount(): number {
    return this.failures
  }

  /** First run now. */
  start(): void {
    void this.trigger()
  }

  /** Runs now unless a run is in progress (then waits for that one). */
  trigger(): Promise<void> {
    if (this.opts.signal.aborted) return Promise.resolve()
    if (this.running) return this.running
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.running = this.run().finally(() => {
      this.running = null
      this.schedule()
    })
    return this.running
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private async run(): Promise<void> {
    let ok = false
    try {
      ok = await this.opts.task()
    } catch (err) {
      this.opts.onError?.(err)
    }
    this.failures = ok ? 0 : this.failures + 1
  }

  private schedule(): void {
    if (this.opts.signal.aborted) return
    const { intervalMs } = this.opts
    const max = this.opts.maxBackoffMs ?? Math.max(intervalMs, 10 * 60_000)
    const delay =
      this.failures === 0
        ? intervalMs
        : backoffDelay(this.failures, intervalMs, max, this.opts.random)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.trigger()
    }, delay)
  }
}
