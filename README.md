# superCommunicator-widgets

Alle Widgets für die Seitenleiste von [superCommunicator](../superCommunicator), plus die gemeinsame Widget-API.

Status: **M5 in Arbeit.** Fertig: Widget-API (apiVersion 1) und die Widgets `clock`, `online-check`, `tailscale`, `mqtt-buttons`, `claude-usage`, `codex-usage`. Die übrigen folgen (siehe `TODO.md` im App-Repo).

## Einbindung

Die App bindet dieses Repo **beim Build** als Git-Submodul ein (ADR-0005 im App-Repo). Zur Laufzeit wird kein Code nachgeladen. Welche Widgets sichtbar sind, in welcher Reihenfolge und mit welcher Konfiguration, steht in der App-Config. In der Seitenleiste lassen sich Widgets anordnen, verschieben und deaktivieren.

Technisch ist das Repo zusätzlich ein npm-Workspace-Paket `@supercommunicator/widgets` (Exporte `./api`, `./registry.main`, `./registry.ui`). Befehle und Arbeitsweise: [AGENTS.md](AGENTS.md).

## Aufbau

```
api/                 Widget-API (Typen, Manifest, Provider-Interface), versioniert
widgets/<id>/
  manifest.ts        Name, Version, apiVersion, Config-Schema, Aktionen, Secrets
  provider.ts        läuft im Main-Prozess der App: holt Daten, führt Aktionen aus
  View.svelte        läuft in der App-UI: zeigt nur Daten an, ruft Aktionen auf
  README.md          Einrichtung (z.B. Node-RED-Flow, Statusline-Skript)
  <typ>.test.ts      Tests mit Fixtures, ohne echte Tokens
widgets/_shared/     Hilfen für Provider (Poller mit Backoff) und Tests (Fake-Kontext)
registry.main.ts     alle Widgets für den Main-Prozess (Manifest plus Provider)
registry.ui.ts       alle Widgets für die App-UI (Manifest plus View)
docs/widget-api.md   Schnittstelle (apiVersion 1)
```

## Widgets

| Widget | Typ | Quelle | Stand |
|---|---|---|---|
| Uhr | `clock` | lokal | fertig, [README](widgets/clock/README.md) |
| HTTP/TCP-Check | `online-check` | Status-Code, Latenz | fertig, [README](widgets/online-check/README.md) |
| Tailscale | `tailscale` | `tailscale status --json` | fertig, [README](widgets/tailscale/README.md) |
| MQTT-Buttons | `mqtt-buttons` | Topic mit Payload senden | fertig, [README](widgets/mqtt-buttons/README.md) |
| Claude-Nutzung | `claude-usage` | Statusline von Claude Code | fertig, [README](widgets/claude-usage/README.md) |
| Codex-Nutzung | `codex-usage` | `~/.codex/sessions/**/rollout-*.jsonl` | fertig, [README](widgets/codex-usage/README.md) |

Geplant:

| Widget | Quelle |
|---|---|
| Node-RED-Buttons | HTTP-In-Nodes |
| Home Assistant | WebSocket-API |
| Kalender | ICS-Geheimadressen |
| Web-Widget | z.B. Grafana-Panel in eigener Session |

## Abhängigkeiten

| Paket | Version | Lizenz | genutzt von |
|---|---|---|---|
| `mqtt` (mqtt.js) | ^5.17.0 | MIT | `mqtt-buttons` (Provider) |
| `aedes` (nur Tests, devDependency der App) | ^1.2.0 | MIT | `mqtt-buttons.test.ts` |

## Lizenz

MIT, siehe [LICENSE](LICENSE). Regeln zu Lizenzen von Abhängigkeiten: ADR-0003 im App-Repo.
