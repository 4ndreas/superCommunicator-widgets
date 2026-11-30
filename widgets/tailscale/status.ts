/**
 * Tolerant parser for `tailscale status --json` (pure, unit tested with a
 * fixture). Unknown fields are ignored, wrong types fall back to defaults.
 * Fields used (research.md 4.2): BackendState, Self, Peer{} with HostName,
 * DNSName, OS, Online, LastSeen, TailscaleIPs.
 */
import type { TailscaleData, TailscalePeer } from './manifest'

export const MAX_PEERS = 100

function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

const str = (v: unknown, max = 253): string => (typeof v === 'string' ? v.slice(0, max) : '')

/** Go zero time ("0001-01-01T00:00:00Z") and invalid dates become null. */
export function parseLastSeen(v: unknown): string | null {
  if (typeof v !== 'string' || v.startsWith('0001-')) return null
  const t = Date.parse(v)
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

export function parsePeer(v: unknown): TailscalePeer | null {
  const p = rec(v)
  if (!p) return null
  const ips = Array.isArray(p.TailscaleIPs)
    ? p.TailscaleIPs.filter((ip): ip is string => typeof ip === 'string').slice(0, 4)
    : []
  const online = p.Online === true
  return {
    hostName: str(p.HostName),
    dnsName: str(p.DNSName).replace(/\.$/, ''),
    os: str(p.OS, 32),
    online,
    lastSeen: online ? null : parseLastSeen(p.LastSeen),
    ips: ips.map((ip) => ip.slice(0, 45)),
  }
}

export interface ParsedStatus {
  backendState: string
  self: TailscalePeer | null
  peers: TailscalePeer[]
}

/** null when the root is not an object (not a status output at all). */
export function parseStatus(json: unknown): ParsedStatus | null {
  const root = rec(json)
  if (!root) return null
  const peerMap = rec(root.Peer) ?? {}
  const peers = Object.values(peerMap)
    .map(parsePeer)
    .filter((p): p is TailscalePeer => p !== null)
  return {
    backendState: str(root.BackendState, 32) || 'unknown',
    self: parsePeer(root.Self),
    peers,
  }
}

/** Short name of a peer: HostName, else the first label of DNSName. */
function names(p: TailscalePeer): string[] {
  const out = [p.hostName.toLowerCase()]
  if (p.dnsName) {
    out.push(p.dnsName.toLowerCase())
    out.push((p.dnsName.split('.')[0] ?? '').toLowerCase())
  }
  return out.filter(Boolean)
}

/** Filter by chosen host names (case-insensitive); empty filter = all. Sorted: online first, then name. */
export function selectPeers(
  status: ParsedStatus,
  hosts: readonly string[],
  showSelf: boolean,
): TailscaleData {
  const wanted = hosts.map((h) => h.trim().toLowerCase()).filter(Boolean)
  const matches = (p: TailscalePeer): boolean =>
    wanted.length === 0 || names(p).some((n) => wanted.includes(n))
  const peers = status.peers
    .filter(matches)
    .sort((a, b) =>
      a.online === b.online ? a.hostName.localeCompare(b.hostName) : a.online ? -1 : 1,
    )
    .slice(0, MAX_PEERS)
  const all = [...status.peers, ...(status.self ? [status.self] : [])]
  const missing = wanted.filter((w) => !all.some((p) => names(p).includes(w)))
  return {
    backendState: status.backendState,
    self: showSelf ? status.self : null,
    peers,
    missing,
  }
}

/** German text for BackendState values other than Running. */
export function backendStateText(state: string): string {
  switch (state) {
    case 'NeedsLogin':
      return 'Tailscale: Anmeldung nötig.'
    case 'NeedsMachineAuth':
      return 'Tailscale: Gerät wartet auf Freigabe im Admin-Bereich.'
    case 'Stopped':
      return 'Tailscale ist gestoppt.'
    case 'Starting':
      return 'Tailscale startet.'
    case 'NoState':
      return 'Tailscale ist nicht bereit.'
    default:
      return `Tailscale ist nicht verbunden (${state}).`
  }
}
