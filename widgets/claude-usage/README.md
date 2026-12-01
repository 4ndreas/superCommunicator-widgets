# Widget `claude-usage` (Claude-Nutzung)

Zeigt die Auslastung der Claude-Limits wie das Vorbild claude-usage-widget (Idee, kein Code): je Fenster (5 Stunden, Woche, pro Modell) Balken mit Prozent, Ring "vergangen", "Reset in" und Uhrzeit des Resets. Zwei Quellen (Feld "Quelle"):

| Quelle | Weg | Status |
|---|---|---|
| `claude-ai` (Standard) | Anmeldung bei claude.ai in einem App-Fenster, danach Abruf der Nutzungsseite wie im Vorbild | inoffiziell, kann brechen, formal gegen die Nutzungsbedingungen; Opt-in (F17, erweitert 2026-12-01) |
| `statusline` | Statusline-Skript von Claude Code (offizielle Schnittstelle) | liefert nur bei Nutzung der Claude-Code-CLI |

## Quelle claude.ai

1. Widget hinzufügen (oder Quelle "claude.ai" wählen). Die Karte zeigt "Bei claude.ai anmelden" und den Risikohinweis.
2. Klick öffnet ein Fenster der App mit claude.ai. Anmelden (E-Mail, Google, Apple oder Microsoft). Das Fenster schließt sich, sobald claude.ai das Cookie `sessionKey` setzt.
3. Danach liest das Widget alle 5 Minuten (Feld "Intervall", min. 2) `GET https://claude.ai/api/organizations` und `GET https://claude.ai/api/organizations/<uuid>/usage`. "Abmelden" unten in der Karte löscht die ganze Sitzung.

Sicherheit: eigene Partition `persist:websession-claude-ai` (keine Tab-Cookies), Fenster ohne Node und Preload, Navigation nur zu claude.ai und zu Google, Apple, Microsoft. Das Widget selbst sieht nie Cookies, nur das geparste JSON; Cookies stehen nie in Einstellungen, Export oder Logs. Das Fenster öffnet sich nur nach einem Klick.

| Feld (aus dem Code des Vorbilds verifiziert, 2026-12-01) | Bedeutung | Konfidenz |
|---|---|---|
| `/api/organizations[]`: `capabilities` enthält `chat`, `raven_type: "team"` bevorzugt, `uuid` | Organisation | hoch |
| `/usage`: `five_hour`, `seven_day` mit `utilization` | Prozent 0 bis 100 | hoch |
| `resets_at` | ISO-Zeit (Vorbild liest mit `new Date(...)`); das Widget akzeptiert auch Sekunden | mittel |
| `seven_day_opus`, `seven_day_sonnet` (oft `null`), `limits[]` mit `kind: "weekly_scoped"`, `percent`, `scope.model.display_name` | Wochenlimits pro Modell | mittel |
| Cloudflare blockt einfache Abrufe aus Electron | Vorbild ruft deshalb im versteckten Fenster ab; wir versuchen erst `session.fetch`, dann das Fenster | mittel (F61) |

Zustände: nicht angemeldet bzw. Anmeldung abgelaufen = `unconfigured` mit Anmeldeknopf; Schutzseite, zu viele Anfragen, Formatänderung = `error` (letzte Werte bleiben sichtbar), Backoff bis 30 min; sonst `ok`, der Host setzt `stale`, wenn drei Abrufe ausbleiben.

## Quelle Statusline

### Einrichtung

1. Widget hinzufügen. Die App legt `statusline.mjs` in ihren Datenordner (bei jedem Start aktualisiert):
   - Windows: `%APPDATA%\superCommunicator\widgets\claude-usage\statusline.mjs`
   - Linux: `~/.config/superCommunicator/widgets/claude-usage/statusline.mjs`
2. Den Eintrag aus der Karte (Abschnitt "Einrichtung", Knopf "Kopieren") in `~/.claude/settings.json` übernehmen. Er ersetzt eine vorhandene `statusLine`. Beispiele:
   - Windows: `"statusLine": { "type": "command", "command": "node \"C:/Users/<name>/AppData/Roaming/superCommunicator/widgets/claude-usage/statusline.mjs\"" }`
   - Linux: `"statusLine": { "type": "command", "command": "node '/home/<name>/.config/superCommunicator/widgets/claude-usage/statusline.mjs'" }`
3. Claude Code neu starten und eine Nachricht senden.

Voraussetzungen: Node.js im PATH (F56); claude.ai Pro- oder Max-Abo. Mit API-Schlüssel liefert Claude Code keine `rate_limits`.

Die App trägt nichts selbst in `~/.claude/settings.json` ein (Annahme, offene Frage F54). Enthält der Windows-Pfad `$` oder `` ` `` zusammen mit `'`, gibt es kein sicheres Quoting für Git Bash und PowerShell; die Karte zeigt dann statt des Eintrags einen Hinweis. Das Skript hat die Rechte 0600.

## Was das Skript tut (Version 2)

- liest das Statusline-JSON von stdin und schreibt bei **jedem** Aufruf atomar `statusline.json` neben sich:
  `last_run_at`, `model`, `claude_version` (Feld `version` der Eingabe), `limits_present`, `limits_at`, `rate_limits` (`five_hour`, `seven_day` mit `used_percentage`, `resets_at`) und `input_keys` (nur die Namen der obersten Schlüssel, um Formatänderungen zu erkennen),
- fehlen Limits in der Eingabe (oder einzelne Fenster), übernimmt es die zuletzt bekannten aus der bestehenden Datei, damit Werte zwischen Sitzungen nicht verschwinden,
- speichert nie Pfade, `cwd`, `workspace`, `transcript_path`, Session-IDs oder Inhalte,
- gibt eine kurze Statuszeile aus: `Opus · 5h 24% · 7d 41%` bzw. `Opus · keine Limits`.

Die App schreibt das Skript bei jedem Widget-Start neu, wenn sich die Version geändert hat.

## Verifiziert (code.claude.com/docs/en/statusline, Stand 2026-11-30)

| Punkt | Doku |
|---|---|
| Felder | `rate_limits.five_hour.used_percentage`, `rate_limits.seven_day.used_percentage` (0 bis 100), `rate_limits.*.resets_at` |
| Einheit `resets_at` | Unix-Sekunden (das Widget akzeptiert tolerant auch Millisekunden und ISO) |
| Verfügbarkeit | nur claude.ai Pro und Max (oder Gateway mit Ausgabenlimit), erst nach der ersten API-Antwort; jedes Fenster kann fehlen; nach `resets_at` lässt Claude Code das Fenster weg |
| Statuszeile läuft nicht | ohne Workspace-Trust, bei `disableAllHooks` oder `allowManagedHooksOnly`; Ausgabe nur bei Exit-Code 0 |
| Windows | Befehl läuft über Git Bash, sonst PowerShell; Pfade mit `/` schreiben |
| Aufruf | bei Sitzungsstart, neuer Antwort, `/compact` u.a., entprellt 300 ms |

## Zustände

| Fall | Status | Anzeige |
|---|---|---|
| keine `statusline.json` (Skript lief nie) | `unconfigured` | Anleitung plus "Prüfe: steht unten in Claude Code eine Statuszeile?" |
| Skript läuft, aber nie Limits | `unconfigured` | "Statusline läuft (zuletzt HH:MM), aber Claude Code liefert keine Limits. Nur mit claude.ai Pro/Max-Login, erst nach der ersten Antwort einer Sitzung." |
| letzter Lauf ohne Limits, ältere Werte vorhanden | `stale` | Werte plus "Stand HH:MM" |
| Werte älter als "Veraltet nach" (Standard 30 min) | `stale` | Werte plus "Stand HH:MM" |
| Datei kaputt | `error` | |
| `resets_at` vorbei | | Zeile "Fenster neu begonnen, Stand veraltet" |

## Fehlersuche (laut Doku)

| Symptom | Ursache |
|---|---|
| keine Statuszeile in Claude Code | Ordner nicht als vertrauenswürdig bestätigt (Workspace-Trust); `disableAllHooks: true`; `allowManagedHooksOnly` in verwalteten Einstellungen; Befehl schlägt fehl (z.B. `node` fehlt). `claude --debug` zeigt Fehler und Exit-Code |
| Statuszeile "keine Limits" | Anmeldung per API-Schlüssel statt claude.ai Pro/Max, oder noch keine Antwort in der Sitzung |
| Windows | Claude Code nutzt Git Bash, wenn installiert, sonst PowerShell; der Eintrag funktioniert in beiden |

Die Datei wird per `fs.watch` und zusätzlich alle 15 s per Polling geprüft. Die View rechnet Countdown und Ring jede Minute selbst neu.

## Tests

`claude-usage.test.ts`: Skript mit echtem Node und Fixture-JSON (erlaubte Felder, keine Pfade, Lauf ohne Limits, Merge je Fenster, Datei Version 1), Quoting für Windows und Linux, Parser, Provider (keine Datei, nie Limits, ok, stale, Watcher).
