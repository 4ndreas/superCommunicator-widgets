# Widget `claude-usage` (Claude-Nutzung)

Zeigt die Auslastung der Claude-Limits wie das Vorbild claude-usage-widget (Idee, kein Code): je Fenster (5 Stunden, Woche) Balken mit Prozent, Ring "vergangen", "Reset in" und Uhrzeit des Resets. Quelle ist die offizielle Statusline-Schnittstelle von Claude Code (F17). Keine Web-APIs, keine Zugangsdaten, nichts aus `~/.claude` wird gelesen.

## Einrichtung

1. Widget hinzufügen. Die App legt `statusline.mjs` in ihren Datenordner (bei jedem Start aktualisiert):
   - Windows: `%APPDATA%\superCommunicator\widgets\claude-usage\statusline.mjs`
   - Linux: `~/.config/superCommunicator/widgets/claude-usage/statusline.mjs`
2. Den Eintrag aus der Karte (Abschnitt "Einrichtung", Knopf "Kopieren") in `~/.claude/settings.json` übernehmen. Er ersetzt eine vorhandene `statusLine`. Beispiele:
   - Windows: `"statusLine": { "type": "command", "command": "node \"C:/Users/<name>/AppData/Roaming/superCommunicator/widgets/claude-usage/statusline.mjs\"" }`
   - Linux: `"statusLine": { "type": "command", "command": "node '/home/<name>/.config/superCommunicator/widgets/claude-usage/statusline.mjs'" }`
3. Claude Code neu starten und eine Nachricht senden.

Voraussetzungen: Node.js im PATH (F56); claude.ai Pro- oder Max-Abo. Mit API-Schlüssel liefert Claude Code keine `rate_limits`.

Die App trägt nichts selbst in `~/.claude/settings.json` ein (Annahme, offene Frage F54). Enthält der Windows-Pfad `$` oder `` ` `` zusammen mit `'`, gibt es kein sicheres Quoting für Git Bash und PowerShell; die Karte zeigt dann statt des Eintrags einen Hinweis. Das Skript hat die Rechte 0600.

## Was das Skript tut

- liest das Statusline-JSON von stdin,
- speichert nur `rate_limits.five_hour` und `rate_limits.seven_day` (`used_percentage`, `resets_at`), `model.display_name` und die Uhrzeit atomar als `statusline.json` neben sich; keine Pfade, keine Session-IDs, kein Transcript,
- lässt die Datei unverändert, wenn keine Limits im JSON sind (erste Nachricht einer Sitzung, API-Schlüssel),
- gibt eine kurze Statuszeile aus, z.B. `Opus · 5h 24% · 7d 41%`.

## Verifiziert (code.claude.com/docs/en/statusline, Stand 2026-11-30)

| Punkt | Doku |
|---|---|
| Felder | `rate_limits.five_hour.used_percentage`, `rate_limits.seven_day.used_percentage` (0 bis 100), `rate_limits.*.resets_at` |
| Einheit `resets_at` | Unix-Sekunden (das Widget akzeptiert tolerant auch Millisekunden und ISO) |
| Verfügbarkeit | nur claude.ai Pro und Max (oder Gateway mit Ausgabenlimit), erst nach der ersten API-Antwort; jedes Fenster kann fehlen; nach `resets_at` lässt Claude Code das Fenster weg |
| Windows | Befehl läuft über Git Bash, sonst PowerShell; Pfade mit `/` schreiben |
| Aufruf | bei Sitzungsstart, neuer Antwort, `/compact` u.a., entprellt 300 ms |

## Zustände

| Fall | Status |
|---|---|
| noch keine `statusline.json` | `unconfigured`, Karte zeigt die Anleitung (braucht `viewWhenUnconfigured` in der WidgetCard, F55) |
| Daten älter als "Veraltet nach" (Standard 30 min) | `stale`, Karte zeigt "Stand HH:MM" |
| Datei kaputt | `error` |
| `resets_at` vorbei | Zeile "Fenster neu begonnen, Stand veraltet" |

Die Datei wird per `fs.watch` und zusätzlich alle 15 s per Polling geprüft. Die View rechnet Countdown und Ring jede Minute selbst neu.

## Tests

`claude-usage.test.ts`: Skript mit echtem Node und Fixture-JSON (nur erlaubte Felder in der Datei, keine Pfade), Quoting für Windows und Linux, Parser, Provider (unconfigured, ok, stale, Watcher).
