# Widget `clock` (Uhr)

Zeigt Uhrzeit (groß) und Datum, optional Sekunden und eine zweite Zeitzone.

## Einrichtung

| Feld | Bedeutung | Standard |
|---|---|---|
| Sekunden anzeigen | Sekunden klein neben der Uhrzeit | aus |
| Datum anzeigen | Wochentag, Tag, Monat | an |
| Zweite Zeitzone | IANA-Name, z.B. `America/New_York`, `Asia/Tokyo`; leer = aus | leer |
| Name der zweiten Zeitzone | Anzeigename, z.B. "New York"; leer = IANA-Name | leer |

- Keine Netzwerkzugriffe, keine Secrets, keine Aktionen.
- Die View rechnet die Zeit selbst (Takt auf die volle Sekunde bzw. Minute). Der Provider meldet nur `ok`.
- Neue Konfigurationen der App enthalten eine Uhr (Config-Schema 2).
- Zeitzonen prüft `Intl.DateTimeFormat`; unbekannte Namen lehnt das Schema ab.

## Tests

`format.test.ts`: Formatierung (de-DE, 24 h), Zeitzonen-Versatz, nächster Takt, Schema.
