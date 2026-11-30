/**
 * Single checks (main process). Never throw: every failure is a result with
 * online=false and a short German error text (no URLs, no secrets).
 */
import net from 'node:net'

export interface CheckOutcome {
  online: boolean
  latencyMs: number | null
  httpStatus: number | null
  error: string | null
}

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>

function errorCode(err: unknown): string | null {
  if (typeof err !== 'object' || err === null) return null
  const own = (err as { code?: unknown }).code
  if (typeof own === 'string') return own
  const cause = (err as { cause?: unknown }).cause
  if (typeof cause === 'object' && cause !== null) {
    const code = (cause as { code?: unknown }).code
    if (typeof code === 'string') return code
  }
  return null
}

/** Short German text for network errors. */
export function describeError(err: unknown): string {
  const name = err instanceof Error ? err.name : ''
  if (name === 'TimeoutError') return 'Zeitüberschreitung'
  if (name === 'AbortError') return 'Abgebrochen'
  const code = errorCode(err)
  const message = err instanceof Error ? err.message : ''
  const net = /net::(ERR_[A-Z_]+)/.exec(message)?.[1] ?? code ?? ''
  if (net.includes('REFUSED')) return 'Verbindung abgelehnt'
  if (/NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN/.test(net)) return 'Name nicht auflösbar'
  if (/TIMED_OUT|ETIMEDOUT/.test(net)) return 'Zeitüberschreitung'
  if (/UNREACHABLE|EHOSTUNREACH|ENETUNREACH/.test(net)) return 'Nicht erreichbar'
  if (/CERT|SSL/.test(net)) return 'Zertifikatsfehler'
  if (/RESET|ECONNRESET/.test(net)) return 'Verbindung zurückgesetzt'
  return net ? `Fehler (${net.slice(0, 40)})` : 'Nicht erreichbar'
}

const elapsed = (start: number): number => Math.max(0, Math.round(performance.now() - start))

/**
 * HTTP: HEAD, on 405/501 a GET. online = response with status below 500.
 * The body is never read.
 */
export async function checkHttp(
  fetchFn: FetchFn,
  url: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<CheckOutcome> {
  const request = async (method: 'HEAD' | 'GET'): Promise<{ res: Response; ms: number }> => {
    const start = performance.now()
    const res = await fetchFn(url, {
      method,
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
    })
    const ms = elapsed(start)
    await res.body?.cancel().catch(() => undefined)
    return { res, ms }
  }
  try {
    let { res, ms } = await request('HEAD')
    if (res.status === 405 || res.status === 501) ({ res, ms } = await request('GET'))
    return { online: res.status < 500, latencyMs: ms, httpStatus: res.status, error: null }
  } catch (err) {
    return { online: false, latencyMs: null, httpStatus: null, error: describeError(err) }
  }
}

/** TCP connect with timeout; the socket is closed right after connecting. */
export function checkTcp(
  host: string,
  port: number,
  timeoutMs: number,
  signal: AbortSignal,
  connect: typeof net.connect = net.connect,
): Promise<CheckOutcome> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve({ online: false, latencyMs: null, httpStatus: null, error: 'Abgebrochen' })
      return
    }
    const start = performance.now()
    const socket = connect({ host, port })
    let settled = false
    const finish = (outcome: CheckOutcome): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      socket.destroy()
      resolve(outcome)
    }
    const onAbort = (): void => {
      finish({ online: false, latencyMs: null, httpStatus: null, error: 'Abgebrochen' })
    }
    const timer = setTimeout(() => {
      finish({ online: false, latencyMs: null, httpStatus: null, error: 'Zeitüberschreitung' })
    }, timeoutMs)
    signal.addEventListener('abort', onAbort, { once: true })
    socket.once('connect', () => {
      finish({ online: true, latencyMs: elapsed(start), httpStatus: null, error: null })
    })
    socket.once('error', (err) => {
      finish({ online: false, latencyMs: null, httpStatus: null, error: describeError(err) })
    })
  })
}
