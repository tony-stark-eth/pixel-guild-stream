# cc-session-visualize-stream

Macht die Arbeit laufender Claude-Code-Sessions als animierte Szene sichtbar,
sicher genug für einen öffentlichen Twitch-Stream.

Status: Ereignis-Kern (M1) und Renderer im Gilden-Look (M2) fertig, Live-Betrieb (M3) als Nächstes.

Szene ansehen: `npm run web`, dann `http://127.0.0.1:4781/?source=demo` (erfundene Session) oder ohne Parameter gegen `ccstream run` bzw. `ccstream replay`.

- [Konzept und Plan](docs/konzept.md)
- [Review des Konzepts](docs/review.md)
- [Zehn Optikvorschläge](docs/visual-proposals/)

Echte Transkripte, Konfiguration mit Pfaden und Aufzeichnungen gehören nicht in
dieses Repository.

## Benutzung

Konfiguration: `stream.config.example.yaml` nach `stream.config.yaml` kopieren
und anpassen (Projektpfade müssen echte Pfade sein, keine Symlinks). Die Datei
liegt nie im Repository. Alle Befehle: `node src/cli/main.ts [--config <datei>] <befehl>`
oder `npm run ccstream -- <befehl>`.

- `check`: Konfiguration prüfen und die aufgelösten Projekte anzeigen.
- `sessions`: Sessions der erlaubten Projekte auflisten (angezeigt oder nicht).
- `show <id>` / `hide <id>`: eine Session freigeben oder wieder verbergen
  (eindeutiger Präfix der UUID genügt).
- `tail [--from-start] [--json] [--delay <s>]`: lokale Diagnose. Zeigt die
  Ereignisse als Textzeilen, benutzt einen eigenen temporären Zustand und
  berührt `gate.json` nie. Pausen werden als `PAUSED <grund>` gemeldet.
- `record <datei> [--from-start]`: wie `tail --json`, schreibt NDJSON in eine Datei.
- `replay <datei> [--speed <n>]`: spielt eine Aufzeichnung über den echten Gate
  und den WebSocket ab. Jede Zeile wird vorab geprüft.
- `run`: die eigentliche Pipeline mit WebSocket-Server. Sie startet immer
  pausiert; mit `resume` geht es los.
- `status`, `pause`, `resume`, `panic`: den Gate-Schalter bedienen. `panic`
  pausiert sofort und verwirft den Puffer.
- `compose`: eine `docker-compose.yml` für den Container ausgeben (nur lesende
  Mounts der erlaubten Projekte).
