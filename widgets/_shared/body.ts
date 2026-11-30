/**
 * Bounded reading of response bodies for providers (main process). A widget
 * target could answer with a huge or endless body; read at most `maxBytes`,
 * then cancel the stream and fail. Use instead of res.text()/res.json().
 */

export class BodyTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Antwort zu groß (max. ${String(Math.round(maxBytes / 1024))} KB).`)
    this.name = 'BodyTooLargeError'
  }
}

export const DEFAULT_BODY_MAX_BYTES = 1024 * 1024

/** Body as UTF-8 text, at most maxBytes (Content-Length checked first). */
export async function readTextLimited(
  res: Response,
  maxBytes: number = DEFAULT_BODY_MAX_BYTES,
): Promise<string> {
  const declared = Number(res.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined)
    throw new BodyTooLargeError(maxBytes)
  }
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined)
      throw new BodyTooLargeError(maxBytes)
    }
    chunks.push(value)
  }
  const all = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    all.set(c, offset)
    offset += c.byteLength
  }
  return new TextDecoder('utf-8').decode(all)
}

/** JSON body, at most maxBytes; throws on invalid JSON. */
export async function readJsonLimited(
  res: Response,
  maxBytes: number = DEFAULT_BODY_MAX_BYTES,
): Promise<unknown> {
  return JSON.parse(await readTextLimited(res, maxBytes)) as unknown
}
