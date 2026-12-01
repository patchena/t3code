# 003 – T3 Connect erholt sich sofort nach Netzwechsel

## Ausgangslage

cloudflared hält seine HTTP/2-Verbindungen zur Cloudflare-Edge (TCP 7844) über die Quelladresse, die beim Verbindungsaufbau galt. Fällt diese Adresse oder ihr Pfad weg (VPN an/aus, Mullvad-Split-Tunnel mit maskierter Tunnel-IP, USB-Ethernet ab, Wechsel auf Hotspot), laufen die Verbindungen ins Leere, ohne zu schließen. cloudflared meldet über `/ready` weiter 200, die Edge antwortet für den öffentlichen Hostnamen mit 530.

Gemessen am 2026-12-01 (Laptop „spirit“, Nightly, Mullvad mit ausgenommenem cloudflared):

- Mullvad aus: 530 über mehr als 150 s, bis cloudflared seine Verbindungen selbst verwirft.
- SIGTERM an den hängenden cloudflared beendet ihn nicht; erst ein zweites Signal oder SIGKILL.
- Mit lokalem Neustart des Connectors bei Routenänderung: wieder 200 nach 7 s (Mullvad aus) bzw. 16 s (Mullvad an).

Bestehende Erkennung:

- `apps/server/src/cloud/ManagedEndpointRuntime.ts` `watchConnectorReadiness`: startet nur bei 503 von `/ready` neu; greift hier nicht.
- `apps/server/src/cloud/ConnectReachability.ts`: prüft den öffentlichen Endpunkt bei Readiness-Änderung und alle `RECHECK_INTERVAL` (5 min) und startet erst nach `DEAD_CONNECTOR_RESTART_AFTER` (2 min) anhaltendem 530 neu. Ein Netzwechsel löst keine Prüfung aus; die Erholung dauert bis zu 7 min.
- „Jetzt erneut versuchen“ im Client baut nur die Client-Verbindung neu auf, nicht den Tunnel.

## Ziel

Nach einem lokalen Netzwechsel ist der öffentliche Endpunkt innerhalb von etwa 15 s wieder erreichbar, ohne Neustarts, wenn der Tunnel den Wechsel überlebt hat.

## Umsetzung

1. `ConnectReachability.ts`: Netzwechsel erkennen über einen Fingerabdruck aus `os.networkInterfaces()` (Name und Adresse aller nicht-internen Einträge, sortiert), abgefragt im Abstand von 2 s, solange ein verwalteter Tunnel konfiguriert ist. Eine Änderung gilt erst, wenn der neue Fingerabdruck bei der nächsten Abfrage unverändert ist.
2. Bei einem bestätigten Netzwechsel sofort eine Prüfung anstoßen (gleicher Weg wie Readiness-Änderungen). Liefert sie für einen Connector mit `readyConnections > 0` ein `no_connector`-Ergebnis, startet `restartDeadConnector` ihn ohne die 2-min-Bestätigungsfrist; der Streak beginnt mit dem Netzwechsel als bestätigt. Antwortet der Endpunkt mit 200, passiert nichts.
3. Bestehendes Backoff (`restartAfterMillis`, `RELAY_RESTART_BACKOFF_*`) gilt weiter für Neustarts ohne Netzwechsel. Ein Netzwechsel setzt `restartAfterMillis` auf `DEAD_CONNECTOR_RESTART_AFTER` zurück.
4. `restartConnector` beendet den Prozess mit `forceKillAfter: RELAY_CLIENT_FORCE_KILL_AFTER`; prüfen, dass dieser Pfad auch beim Neustart aus `ConnectReachability` gilt.
5. Plattformen: Linux, macOS und Windows nutzen denselben Fingerabdruck; keine plattformspezifischen Netzwerk-APIs, keine neuen Abhängigkeiten.

## Tests

- `ConnectReachability.test.ts`: Netzwechsel mit 530 führt ohne Wartefrist zu genau einem Neustart; Netzwechsel mit 200 führt zu keinem; ein einzelner abweichender Fingerabdruck ohne Bestätigung löst nichts aus; ohne konfigurierten Tunnel wird nicht abgefragt.
- Zeit über `TestClock`, Interface-Liste über eine injizierbare Quelle; kein Polling mit echten Sleeps.

## Abnahme

- `vp test run apps/server/src/cloud/ConnectReachability.test.ts`, `vp run typecheck`, `vp run check:changed`.
- Real auf „spirit“: Mullvad aus/an und Fiber ab/an; öffentlicher Endpunkt `/.well-known/t3/environment` antwortet jeweils innerhalb von 15 s mit 200; ohne Netzwechsel keine Neustarts im `relay-client.ndjson`.
- Danach im Repo `t3code-patcher` aus `connect.py` den Neustart nach Netzwechsel (Routenüberwachung, `restart`, Routenstand) entfernen; die Split-Tunnel-Ausnahme bleibt.
