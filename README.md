# superCommunicator-widgets

Alle Widgets für die Seitenleiste von [superCommunicator](../superCommunicator), plus die gemeinsame Widget-API.

Status: **Gerüst.** Die Widgets entstehen in Meilenstein M5 der App (siehe `TODO.md` im App-Repo).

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
  provider.test.ts   Tests mit Fixtures, ohne echte Tokens
registry.main.ts     alle Widgets für den Main-Prozess (Manifest plus Provider)
registry.ui.ts       alle Widgets für die App-UI (Manifest plus View)
docs/widget-api.md   Entwurf der Schnittstelle
```

## Geplante Widgets

| Widget | Quelle |
|---|---|
| Uhr | lokal |
| HTTP/TCP-Check | Status-Code, Latenz |
| Tailscale | `tailscale status --json` |
| Node-RED-Buttons | HTTP-In-Nodes |
| Home Assistant | WebSocket-API |
| MQTT-Buttons | Topic mit Payload senden |
| Kalender | ICS-Geheimadressen |
| Claude-Usage | offizielle Statusline-Schnittstelle |
| Codex-Usage | lokale Session-Dateien |
| Web-Widget | z.B. Grafana-Panel in eigener Session |

## Lizenz

MIT, siehe [LICENSE](LICENSE). Regeln zu Lizenzen von Abhängigkeiten: ADR-0003 im App-Repo.
