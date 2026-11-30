import { afterEach, describe, expect, it, vi } from 'vitest'
import { backoffDelay, Poller } from './poll'

afterEach(() => {
  vi.useRealTimers()
})

describe('Poller', () => {
  it('runs now, then every interval; failures back off; success resets', async () => {
    vi.useFakeTimers()
    const abort = new AbortController()
    const results = [true, false, false, true, true]
    let runs = 0
    const poller = new Poller({
      intervalMs: 10_000,
      signal: abort.signal,
      random: () => 0.5,
      task: () => Promise.resolve(results[runs++] ?? true),
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(runs).toBe(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(runs).toBe(2) // fails -> next after 10 s (1st failure = base)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(runs).toBe(3) // fails again -> next after 20 s
    await vi.advanceTimersByTimeAsync(19_000)
    expect(runs).toBe(3)
    await vi.advanceTimersByTimeAsync(1000)
    expect(runs).toBe(4) // ok -> back to 10 s
    expect(poller.failureCount).toBe(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(runs).toBe(5)
    abort.abort()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(runs).toBe(5)
  })

  it('trigger coalesces while running and counts throws as failure', async () => {
    const abort = new AbortController()
    let runs = 0
    let release: () => void = () => undefined
    const errors: unknown[] = []
    const poller = new Poller({
      intervalMs: 60_000,
      signal: abort.signal,
      onError: (e) => errors.push(e),
      task: () =>
        new Promise<boolean>((_resolve, reject) => {
          runs++
          release = () => {
            reject(new Error('x'))
          }
        }),
    })
    const a = poller.trigger()
    const b = poller.trigger()
    expect(a).toBe(b)
    release()
    await a
    expect(runs).toBe(1)
    expect(errors).toHaveLength(1)
    expect(poller.failureCount).toBe(1)
    abort.abort()
  })

  it('backoffDelay', () => {
    expect(backoffDelay(0, 1000, 8000)).toBe(1000)
    expect(backoffDelay(4, 1000, 8000, () => 0.5)).toBe(8000)
    expect(backoffDelay(10, 1000, 8000, () => 1)).toBe(8000)
  })
})
