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

## Twitch-Chat-Herold

`ccstream run` kann pro PR-Eröffnung, PR-Merge und CI-Ergebnis eine kurze
Chatnachricht mit GitHub-Link senden (nur Projekte mit `repo`). Der Herold
hängt hinter dem Gate: Verzögerung und Pause gelten auch für ihn, bei einer
Pause wird die Warteschlange verworfen. Einschalten in `stream.config.yaml`:

```yaml
chat:
  enabled: true
  events: [pr.opened, pr.merged, ci.finished]
  min_gap_seconds: 30
  # env_file: .env.chat   # neben der Konfiguration, Rechte 0600, nie im Repository
```

Die Zugangsdaten stehen als `KEY=VALUE` in `env_file`: `TWITCH_CLIENT_ID`,
`TWITCH_CHAT_USER_ID`, `TWITCH_CHAT_ACCESS_TOKEN`, `TWITCH_CHAT_REFRESH_TOKEN`,
optional `TWITCH_BROADCASTER_ID` (Standard: der eigene Kanal). Fehlt etwas,
läuft der Stream ohne Chat weiter. Bei HTTP 401 wird einmal erneuert und die
neuen Token werden atomar in die Datei zurückgeschrieben. Mindestabstand
`min_gap_seconds`, höchstens 5 wartende Nachrichten, gleiche Nachricht
innerhalb von 10 Minuten nur einmal, ein Scanner-Treffer sendet nichts.

### Chat-Befehle

Mit `chat.commands.enabled: true` liest `ccstream run` den Chat (EventSub über
WebSocket, Token-Scope `user:read:chat`) und beantwortet feste Befehle:
`!help`, `!about`, `!project`, `!pr`, `!commit`, `!cheer` (löst `viewer.cheered` aus, keine
Antwort) und `!feedback <Text>` (eine JSON-Zeile in `<state_dir>/feedback.ndjson`,
Rechte 0600, höchstens 2000 Zeilen; der Text wird nie zurückgesendet, geloggt
oder in ein Ereignis übernommen). Alles andere im Chat wird verworfen. Jede
Befehlsart antwortet höchstens alle 30 Sekunden, ein Nutzer wird höchstens alle
20 Sekunden bedient. Bei Pause antworten `!project` und `!pr` mit
`⏸ The guild is resting.`.

```yaml
chat:
  enabled: true
  commands:
    enabled: true
    greet: true
    allow: [help, about, project, pr, commit, cheer, feedback]
```

Mit `greet: true` (Standard) begrüßt der Herold jede Person bei ihrer ersten
Nachricht im Lauf mit einem festen Text ohne Namen, höchstens alle 120
Sekunden; weitere Neue in dieser Zeit gelten als begrüßt. Nicht begrüßt werden
der Broadcaster und der Chat-Account; bei pausiertem Gate gibt es keine
Begrüßung. Wer als Erstes `!help` oder `!about` schreibt, bekommt keine
Extra-Zeile. Gemerkt wird nur die Nutzer-Id, im Speicher (höchstens 5000).

`!commit` antwortet mit `🎲 ` und einem zufälligen Spruch aus
`src/fun/commit-jokes.ts` (kuratiert, nicht zweimal derselbe unter den letzten
zehn). Bei Pause antwortet der Befehl wie `!project` mit `⏸ The guild is resting.`.
Quelle: Commit messages: ngerakines/commitment (MIT), Lizenztext in der Datei.

Mit `greet_lurkers: true` (Standard, wirkt nur mit `greet`) fragt der Herold
alle 60 Sekunden die Liste der Anwesenden ab (`Get Chatters`, Scope
`moderator:read:chatters`, höchstens 5 Seiten) und begrüßt auch stille
Zuschauer, mit derselben Merkliste und Drossel. Die erste Liste nach dem Start
wird nur gemerkt, damit ein Neustart nicht alle begrüßt. Bei 403 wird einmal
gewarnt und die Abfrage abgeschaltet.
