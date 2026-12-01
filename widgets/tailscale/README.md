# Widget `tailscale`

Zeigt Geräte im Tailnet aus `tailscale status --json`: LED online/offline, Hostname, erste Tailscale-IP bzw. "zuletzt gesehen".

## Voraussetzungen

- Tailscale ist auf diesem Rechner installiert und angemeldet. Das Widget nutzt nur die lokale CLI, keine Cloud-API (Leitplanke 1).
- Aufruf per `execFile` mit festen Argumenten `status --json`, nie über eine Shell.

| OS | CLI | Stand |
|---|---|---|
| Windows | nur absolut: `%ProgramW6432%\Tailscale\tailscale.exe` bzw. `%ProgramFiles%\...` (Standardpfad des Installers). Kein Rückfall auf `PATH`, weil Windows bloße Dateinamen zuerst im aktuellen Ordner sucht (Security-Review M5, N2) | Pfad nicht verifiziert, ungetestet |
| Linux (Ubuntu) | `tailscale` aus `PATH` (Paket installiert `/usr/bin/tailscale`) | in dieser Umgebung nur mit Fake-Exec getestet |
| macOS | `/Applications/Tailscale.app/Contents/MacOS/Tailscale`, sonst `PATH` | nicht verifiziert, ungetestet |

Unter Linux darf ein normaler Benutzer `tailscale status` in der Regel ohne `sudo` aufrufen (Annahme, Konfidenz mittel). Sonst meldet das Widget einen Fehler.

## Einrichtung

| Feld | Bedeutung | Standard |
|---|---|---|
| Geräte | Liste von Hostnamen (HostName oder erster Teil des DNS-Namens, Groß/klein egal); leer = alle | leer |
| Dieses Gerät anzeigen | eigene Zeile für `Self` | an |
| Intervall (Sekunden) | 10 bis 3600 | 60 |

## Zustände

| Fall | Status | Meldung |
|---|---|---|
| CLI nicht gefunden | `unconfigured` | "Tailscale-CLI nicht gefunden. Ist Tailscale installiert?" |
| Dienst läuft nicht | `error` | "Tailscale-Dienst läuft nicht." |
| `BackendState` nicht `Running` (z.B. `Stopped`, `NeedsLogin`) | `offline` | Text je Zustand |
| sonst | `ok` | |

Aktualität: Kommt drei Intervalle lang kein neues Ergebnis, setzt die App die Karte auf "Stand HH:MM" (host-seitige Frist). Nach Aufwachen aus dem Ruhezustand oder Entsperren fragt das Widget sofort neu ab.

Bedeutung der Felder (pkg.go.dev `ipn/ipnstate`): `Online` heißt, das Gerät ist mit der Tailscale-Steuerungsebene verbunden; der Wert kommt vom Koordinationsserver. Ein hart abgeschaltetes Gerät gilt erst als offline, wenn der Server die Verbindung verliert (Dauer nicht verifiziert). `Active` heißt, es gingen in den letzten zwei Minuten Pakete an das Gerät. `LastSeen` gibt es nur für Offline-Geräte. Hinweise, dass Windows veraltete Werte liefert: keine gefunden (Konfidenz niedrig).

Fehler verlängern das Intervall mit Backoff und Jitter (bis 10 min). Gewählte Geräte, die im Tailnet fehlen, stehen unter "Nicht im Tailnet". Aktion `refresh` (Knopf "Aktualisieren").

## Tests

`tailscale.test.ts` mit `fixtures/status.json` (erfundene Namen und IPs aus dem CGNAT-Bereich): Parser, Filter, CLI-Kandidaten je OS, Fehlerfälle mit Fake-Exec.
