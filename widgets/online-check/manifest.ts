import { z } from 'zod'
import { WIDGET_API_VERSION, type WidgetManifest } from '../../api'

/** Payload of actions without data (UI calls invoke(id, 'refresh')). */
const NoPayload = z.union([z.undefined(), z.null(), z.strictObject({})])

/** Poll interval in seconds (min. 10 s, max. 1 h). */
const intervalSec = (defaultSec: number) => z.number().int().min(10).max(3600).default(defaultSec)

// Target parsing (pure): http(s) URL without credentials, or host:port for a
// TCP connect (hostname, IPv4, or [IPv6]:port).
export type Target = { kind: 'http'; url: string } | { kind: 'tcp'; host: string; port: number }

const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i
const IPV6 = /^[0-9a-f:.]{2,45}$/i

function parsePort(raw: string): number | null {
  if (!/^\d{1,5}$/.test(raw)) return null
  const port = Number(raw)
  return port >= 1 && port <= 65535 ? port : null
}

export function parseTarget(input: string): Target | null {
  const raw = input.trim()
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
      if (!url.hostname || url.username || url.password) return null
      return { kind: 'http', url: url.href }
    } catch {
      return null
    }
  }
  const v6 = /^\[([^\]]+)\]:(\d+)$/.exec(raw)
  if (v6) {
    const host = v6[1] ?? ''
    const port = parsePort(v6[2] ?? '')
    return IPV6.test(host) && host.includes(':') && port ? { kind: 'tcp', host, port } : null
  }
  const m = /^([^:/\s]+):(\d+)$/.exec(raw)
  if (!m) return null
  const host = m[1] ?? ''
  const port = parsePort(m[2] ?? '')
  return HOSTNAME.test(host) && port ? { kind: 'tcp', host: host.toLowerCase(), port } : null
}

export const TargetSchema = z.object({
  name: z.string().trim().min(1).max(40),
  target: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine((v) => parseTarget(v) !== null, { error: 'http(s)-Adresse oder host:port' }),
})

export const configSchema = z.object({
  intervalSec: intervalSec(60),
  /** Per target, max. 15 s (limit of ctx.fetch). */
  timeoutSec: z.number().int().min(1).max(15).default(5),
  targets: z.array(TargetSchema).max(20).default([]),
})
export type OnlineCheckConfig = z.infer<typeof configSchema>

export interface CheckResult {
  name: string
  kind: 'http' | 'tcp'
  online: boolean
  latencyMs: number | null
  httpStatus: number | null
  error: string | null
}

export interface OnlineCheckData {
  results: CheckResult[]
  checkedAt: string
}

export const manifest: WidgetManifest<OnlineCheckConfig> = {
  type: 'online-check',
  name: 'Online-Check',
  description: 'Prüft Webseiten (HTTP) und Dienste (TCP host:port) auf Erreichbarkeit und Latenz.',
  version: '1.0.0',
  apiVersion: WIDGET_API_VERSION,
  configSchema,
  defaults: { intervalSec: 60, timeoutSec: 5, targets: [] },
  fields: [
    {
      key: 'targets',
      label: 'Ziele',
      kind: 'list',
      addLabel: 'Ziel hinzufügen',
      maxItems: 20,
      itemFields: [
        { key: 'name', label: 'Name', kind: 'text', placeholder: 'z.B. NAS' },
        {
          key: 'target',
          label: 'Ziel',
          kind: 'text',
          placeholder: 'https://nas.local/ oder nas.local:22',
          help: 'http(s)-Adresse (Statuscode) oder host:port (TCP-Verbindung).',
        },
      ],
    },
    {
      key: 'intervalSec',
      label: 'Intervall (Sekunden)',
      kind: 'number',
      min: 10,
      max: 3600,
      step: 10,
    },
    { key: 'timeoutSec', label: 'Zeitlimit (Sekunden)', kind: 'number', min: 1, max: 15, step: 1 },
  ],
  actions: { refresh: NoPayload },
  manualRefresh: true,
}
