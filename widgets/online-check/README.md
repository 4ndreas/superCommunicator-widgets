# Widget `online-check` (Online-Check)

Prüft eine Liste von Zielen im Intervall und zeigt je Ziel eine LED (online/offline), die Latenz und bei HTTP den Statuscode.

## Einrichtung

| Feld | Bedeutung | Standard |
|---|---|---|
| Ziele | Liste aus Name und Ziel (max. 20) | leer |
| Ziel | `https://host/pfad` bzw. `http://...` (HTTP) oder `host:port` bzw. `[IPv6]:port` (TCP) | |
| Intervall (Sekunden) | 10 bis 3600 | 60 |
| Zeitlimit (Sekunden) | je Ziel, 1 bis 15 | 5 |

Beispiele: `https://grafana.local:3000/api/health`, `nas.local:22`, `192.168.1.10:1883`, `[fd00::1]:80`.

## Verhalten

- HTTP: `HEAD`, bei 405/501 ein `GET` (Body wird nicht gelesen). Online heißt: Antwort mit Status unter 500 (auch 401/404 zeigen, dass der Server läuft). Läuft über `ctx.fetch` (eigene Session `persist:widgets`, keine Tab-Cookies, Zeitlimit des Hosts 15 s).
- TCP: Verbindungsaufbau mit Zeitlimit, danach sofort schließen (`node:net`).
- Kein ICMP-Ping (braucht je nach OS Rechte, research.md 4.2).
- Zugangsdaten in URLs (`user:pass@`) lehnt das Schema ab. Selbstsignierte HTTPS-Zertifikate gelten als Fehler ("Zertifikatsfehler"), siehe offene Frage F50 im App-Repo.
- Aktion `refresh` (Knopf "Aktualisieren") prüft sofort.
- Keine Ziele: Status `unconfigured`.

## Tests

`online-check.test.ts`: Zielformat, HTTP mit gefälschtem fetch (HEAD, Fallback GET, Fehlertexte), TCP gegen lokalen Server, Provider mit Fake-Kontext.
