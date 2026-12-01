# Widget `codex-usage` (Codex-Nutzung)

Zeigt die Auslastung der Codex-Limits aus den lokalen Sitzungsdateien von Codex: je Fenster Balken, Ring "vergangen", "Reset in" und Uhrzeit. Fensternamen kommen generisch aus `window_minutes` (300 = "5 Stunden", 10080 = "Woche"), nichts ist fest verdrahtet (F18).

## Einrichtung

Normalerweise nichts: Das Widget liest `$CODEX_HOME/sessions` bzw. `~/.codex/sessions`. Anderer Ordner: Feld "Codex-Ordner" (lokaler absoluter Pfad, `~/` erlaubt; UNC- und Gerätepfade wie `\\server`, `//server`, `\\?\` sind abgelehnt). Beim Profil-Import wird das Feld geleert (`pathFields`). Werte erscheinen nach der ersten Antwort in einer Codex-Sitzung mit ChatGPT-Anmeldung (mit API-Schlüssel enthält das Event keine Limits).

| Feld | Standard |
|---|---|
| Codex-Ordner | leer = `$CODEX_HOME`, sonst `~/.codex` |
| Intervall (Sekunden) | 60 (min. 10), zusätzlich `fs.watch` auf `sessions/` |
| Veraltet nach (Minuten) | 30 |

## Datenschutz

- Kandidaten: alle `sessions/**/rollout-*.jsonl` der letzten 31 Tagesordner plus ältere Dateien mit mtime in den letzten 31 Tagen (max. 150). Codex legt eine Sitzung im Ordner ihres **Starttags** (lokale Zeit) an und schreibt dort weiter. Für jeden Kandidaten werden nur die letzten 64 KB gelesen und davon nur das Feld `timestamp` am Zeilenanfang der letzten Zeile (gepuffert, solange mtime und Größe gleich bleiben). Die 5 Dateien mit der neuesten Zeile werden weiter durchsucht. Zeitstempel mehr als einen Tag in der Zukunft zählen beim Ranking nicht (falsche Uhr, kaputte Zeile). Grund (Feldbericht 2026-12-01): ein Werkzeug hatte alle ~130 Dateien gleichzeitig angefasst, die mtime war wertlos.
- Jede Datei wird vom Ende her in Stücken zu 256 KB gelesen, bis das letzte `token_count`-Event gefunden ist (max. 16 MB je Datei; große Werkzeugausgaben verdecken das Event so nicht). Über alle 5 Dateien gewinnt das Event mit dem neuesten Zeitstempel der Zeile (parallele Sitzungen).
- Jede Zeile wird geparst und sofort verworfen, wenn sie nicht oben `type: "event_msg"` mit `payload.type: "token_count"` hat. Keine Textsuche über Inhalte.
- Aus passenden Zeilen werden nur `used_percent`, `window_minutes`, `resets_at` (bzw. ältere Varianten), `plan_type` und der Zeitstempel übernommen. Nichts wird gespeichert oder geloggt.

## Format (verifiziert an openai/codex, Branch main, 2026-11-30)

| Punkt | Quelle | Konfidenz |
|---|---|---|
| Zeile `{ timestamp, type: "event_msg", payload: { type: "token_count", info, rate_limits } }` | `RolloutLine`/`RolloutItem` (`#[serde(tag = "type", content = "payload")]`), `EventMsg` (`tag = "type"`, snake_case) | hoch |
| `rate_limits.primary`/`secondary`: `used_percent` (f64, kann über 100), `window_minutes`, `resets_at` (Unix-Sekunden) | `RateLimitWindow` in `codex-rs/protocol/src/protocol.rs` | hoch |
| `token_count` wird in Rollouts gespeichert | `codex-rs/rollout/src/policy.rs` | hoch |
| Ordner `sessions/YYYY/MM/DD/rollout-<zeit>-<id>.jsonl`, `CODEX_HOME` | `codex-rs/rollout`, `utils/home-dir` | hoch |
| ältere CLIs: `resets_in_seconds` (z.B. 0.44, 0.46), flach `primary_used_percent`/`primary_window_minutes` (0.40) | Tags `rust-v0.40.0` bis `rust-v0.46.0` | hoch (Quellen), mittel (ob solche Dateien noch vorkommen) |
| alte Dateien werden zu `.jsonl.zst` komprimiert (erst nach 7 Tagen ohne Änderung, `MIN_ROLLOUT_AGE`), das Widget überspringt sie | `codex-rs/rollout/src/compression.rs` | hoch (F57) |
| Sitzungsordner nach **Starttag** in lokaler Zeit (`OffsetDateTime::now_local`), Items werden sofort angehängt und geflusht | `codex-rs/rollout/src/recorder.rs` (`precompute_new_rollout_path`, Writer) | hoch |
| SQLite (`state_db`) dient als Index der Threads; die Ereignisse stehen weiter in den JSONL-Dateien. Archivierte Sitzungen liegen flach in `archived_sessions/` (vom Widget nicht gelesen, sie laufen nicht mehr) | `codex-rs/rollout/src/lib.rs`, `state_db.rs` | mittel |

Wenn "Stand" alt bleibt, obwohl Codex benutzt wurde: Ist "letzte Session-Aktivität" neu, das Limit-Event aber alt, hat Codex seither keine Limits gemeldet (z.B. Anmeldung per API-Schlüssel oder Antworten ohne Limit-Header; nicht verifiziert). Ist auch die Aktivität alt, liegt die Sitzung woanders (`CODEX_HOME`, Feld "Codex-Ordner").

Das Format ist kein offizielles Interface; es kann sich ändern. Unbekannte Felder werden ignoriert, kaputte Zeilen übersprungen.

## Zustände

| Fall | Status |
|---|---|
| Ordner fehlt | `unconfigured` mit Pfad |
| keine `token_count`-Events mit Limits | `unconfigured` |
| Event älter als "Veraltet nach" | `stale` ("Stand HH:MM" = Zeitstempel des letzten `token_count`-Events); die Karte zeigt dazu "letzte Session-Aktivität: HH:MM · letztes Limit-Event: HH:MM" (Aktivität = Zeitstempel der neuesten Zeile) |
| sonst | `ok` |

## Tests

`codex-usage.test.ts` mit `fixtures/codex-home` (gemischte Events, Zeilen mit Inhaltsmarker, `rate_limits: null`, kaputte und abgeschnittene Zeilen, alte Feldvariante, `.zst`) und `fixtures/codex-empty`.
