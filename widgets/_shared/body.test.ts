import { describe, expect, it } from 'vitest'
import { BodyTooLargeError, readJsonLimited, readTextLimited } from './body'

function streamed(chunks: string[], onCancel?: () => void): Response {
  let i = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const c = chunks[i++]
      if (c === undefined) controller.close()
      else controller.enqueue(new TextEncoder().encode(c))
    },
    cancel() {
      onCancel?.()
    },
  })
  return new Response(body)
}

describe('bounded body reading', () => {
  it('reads small bodies and JSON', async () => {
    expect(await readTextLimited(new Response('hallo ä'))).toBe('hallo ä')
    expect(await readJsonLimited(new Response('{"a":1}'))).toEqual({ a: 1 })
    expect(await readTextLimited(new Response(null))).toBe('')
  })

  it('rejects by Content-Length before reading', async () => {
    const res = new Response('x', { headers: { 'content-length': '5000' } })
    await expect(readTextLimited(res, 1000)).rejects.toBeInstanceOf(BodyTooLargeError)
  })

  it('stops an endless stream after the limit and cancels it', async () => {
    let cancelled = false
    const chunks = Array.from({ length: 1000 }, () => 'x'.repeat(1000))
    await expect(
      readTextLimited(
        streamed(chunks, () => {
          cancelled = true
        }),
        10_000,
      ),
    ).rejects.toThrow(/zu groß/)
    expect(cancelled).toBe(true)
  })

  it('invalid JSON throws', async () => {
    await expect(readJsonLimited(new Response('nope'))).rejects.toThrow()
  })
})
