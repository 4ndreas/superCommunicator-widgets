import { z } from 'zod'
import { WIDGET_API_VERSION, type WidgetManifest } from '../../api'

/** Payload of actions without data (UI calls invoke(id, 'refresh')). */
const NoPayload = z.union([z.undefined(), z.null(), z.strictObject({})])

/** Poll interval in seconds (min. 10 s, max. 1 h). */
const intervalSec = (defaultSec: number) => z.number().int().min(10).max(3600).default(defaultSec)

export const configSchema = z.object({
  intervalSec: intervalSec(60),
  /** Host names (HostName or first label of DNSName) to show; empty = all peers. */
  hosts: z
    .array(z.object({ name: z.string().trim().min(1).max(253) }))
    .max(50)
    .default([]),
  showSelf: z.boolean().default(true),
})
export type TailscaleConfig = z.infer<typeof configSchema>

export interface TailscalePeer {
  hostName: string
  dnsName: string
  os: string
  online: boolean
  /** ISO time, null when unknown or online. */
  lastSeen: string | null
  ips: string[]
}

export interface TailscaleData {
  backendState: string
  self: TailscalePeer | null
  peers: TailscalePeer[]
  /** Names from the filter that are not in the tailnet. */
  missing: string[]
}

/** "gerade eben", "vor 5 Min.", "vor 3 Std.", "vor 2 Tagen" (pure, View and tests). */
export function formatAgo(iso: string | null, now: number): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const min = Math.floor(Math.max(0, now - t) / 60_000)
  if (min < 1) return 'gerade eben'
  if (min < 60) return `vor ${String(min)} Min.`
  const h = Math.floor(min / 60)
  if (h < 48) return `vor ${String(h)} Std.`
  return `vor ${String(Math.floor(h / 24))} Tagen`
}

export const manifest: WidgetManifest<TailscaleConfig> = {
  type: 'tailscale',
  name: 'Tailscale',
  description: 'Geräte im Tailnet mit online/offline und "zuletzt gesehen" (tailscale status).',
  version: '1.0.0',
  apiVersion: WIDGET_API_VERSION,
  configSchema,
  defaults: { intervalSec: 60, hosts: [], showSelf: true },
  fields: [
    {
      key: 'hosts',
      label: 'Geräte',
      kind: 'list',
      addLabel: 'Gerät hinzufügen',
      maxItems: 50,
      help: 'Leer = alle Geräte im Tailnet.',
      itemFields: [{ key: 'name', label: 'Hostname', kind: 'text', placeholder: 'z.B. nas' }],
    },
    { key: 'showSelf', label: 'Dieses Gerät anzeigen', kind: 'boolean' },
    {
      key: 'intervalSec',
      label: 'Intervall (Sekunden)',
      kind: 'number',
      min: 10,
      max: 3600,
      step: 10,
    },
  ],
  actions: { refresh: NoPayload },
  manualRefresh: true,
}
