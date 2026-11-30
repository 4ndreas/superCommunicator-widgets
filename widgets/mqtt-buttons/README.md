# Widget `mqtt-buttons` (MQTT-Buttons)

Knöpfe, die eine feste Nachricht an ein MQTT-Topic senden (z.B. Licht, Szene). Optional zeigt jeder Knopf den Zustand aus einem Status-Topic (LED an/aus oder letzter Wert).

## Einrichtung

| Feld | Bedeutung | Standard |
|---|---|---|
| Broker | `mqtt://host:port` (unverschlüsselt) oder `mqtts://host:port` (TLS); ohne Port 1883 bzw. 8883 | leer |
| Benutzer | Benutzername am Broker, leer = ohne Anmeldung | leer |
| Passwort | Secret: liegt verschlüsselt im SecretStore, nie in `config.json`, nie im Export | nicht gesetzt |
| Client-ID | optional; leer = `sc-<Instanz-ID>` | leer |
| Buttons | max. 20 | leer |

Je Button:

| Feld | Bedeutung |
|---|---|
| Beschriftung | Text auf dem Knopf |
| Topic | Ziel-Topic, ohne Platzhalter `#` und `+` |
| Payload | gesendeter Text (max. 1024 Zeichen) |
| QoS | 0 oder 1 (bei 1 wartet das Widget max. 10 s auf die Bestätigung) |
| Retain | Broker speichert die Nachricht |
| Status-Topic | optional; das Widget abonniert genau dieses Topic (keine Platzhalter) |
| Payload für "an" | optional; gleiche Nachricht auf dem Status-Topic = LED an, andere = aus; leer = letzter Wert als Text |

Beispiel (Tasmota-Steckdose): Topic `cmnd/steckdose/POWER`, Payload `TOGGLE`, Status-Topic `stat/steckdose/POWER`, Payload für "an" `ON`.

## Verhalten und Sicherheit

- Topic und Payload kommen ausschließlich aus der Konfiguration. Die UI ruft nur `press` mit `{ index }` auf; der Host prüft Aktion und Payload-Schema, das Rate-Limit (5/s) und der Provider den Index.
- Zugangsdaten in der Broker-URL (`user:pass@`) lehnt das Schema ab; das Passwort gehört in das Secret-Feld.
- Bei `mqtt://` geht das Passwort unverschlüsselt über das Netz. Das Feld hat einen Hilfetext, und mit gesetztem Passwort meldet der Provider `data.insecureAuth: true`; die View zeigt dann einen dezenten Hinweis. Besser `mqtts://` (Security-Review M5, N3).
- Eine Verbindung je Widget, dauerhaft offen. Bei Verbindungsverlust Status `offline` und neuer Versuch mit Backoff und Jitter (2 s bis 60 s). "Aktualisieren" verbindet sofort neu.
- `mqtts://` prüft das Zertifikat des Brokers gegen die System-CAs. Eigene CAs oder selbstsignierte Zertifikate werden noch nicht unterstützt (offene Frage F51 im App-Repo).
- MQTT 3.1.1, `clean: true`, Keepalive 30 s.

## Tests

`mqtt-buttons.test.ts` gegen einen In-Process-Broker (`aedes`, devDependency der App): Verbinden mit Passwort aus `getSecret`, `press` kommt beim Abonnenten an, Status-Topic schaltet die LED, Verbindungsverlust führt zu `offline` und Reconnect, falsches Passwort zu `offline` mit Meldung. Dazu Schema-Tests (URL, Topics).
