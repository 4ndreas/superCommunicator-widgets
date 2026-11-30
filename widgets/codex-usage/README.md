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

- Gelesen werden nur die neuesten 5 Dateien `sessions/**/rollout-*.jsonl` (nach Änderungszeit, max. 31 Tagesordner) und davon je nur die letzten 256 KB.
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
| alte Dateien werden zu `.jsonl.zst` komprimiert, das Widget überspringt sie | `codex-rs/rollout/src/compression.rs` | mittel (F57) |

Das Format ist kein offizielles Interface; es kann sich ändern. Unbekannte Felder werden ignoriert, kaputte Zeilen übersprungen.

## Zustände

| Fall | Status |
|---|---|
| Ordner fehlt | `unconfigured` mit Pfad |
| keine `token_count`-Events mit Limits | `unconfigured` |
| Event älter als "Veraltet nach" | `stale` ("Stand HH:MM") |
| sonst | `ok` |

## Tests

`codex-usage.test.ts` mit `fixtures/codex-home` (gemischte Events, Zeilen mit Inhaltsmarker, `rate_limits: null`, kaputte und abgeschnittene Zeilen, alte Feldvariante, `.zst`) und `fixtures/codex-empty`.
