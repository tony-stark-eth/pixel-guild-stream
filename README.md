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
- `stats [Stunden]`: Tabelle der anonymen Stundenstatistik (Standard 24 h) mit Summen.
- `status`, `pause`, `closing`, `resume`, `panic`: den Gate-Schalter bedienen. `panic`
  pausiert sofort und verwirft den Puffer. `closing` pausiert wie `pause`, mit dem
  Grund "closing" (Tagesende, Regel 32): Der Herold sendet dazu die Chronik-Zeile.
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

Boss-Kampf (Regel 33): Ein rotes `ci.finished` ersetzt die Zeile "Trial failed" durch
`👹 A bug demon broke into the hall (<Label>'s CI is red). Type !attack to help!`;
das nächste grüne `ci.finished` des Projekts sendet `⚔️ The bug demon is slain! <Label>'s CI is green again.`.
Chronik (Regel 32): Beim Pausengrund `closing` (`ccstream closing`) sendet der Herold einmal je lokalem Tag
`📜 Chronicle of the day: N PRs merged, M commits, K deeds. Busiest: <Label>.`
(Zähler seit lokaler Mitternacht aus freigegebenen Ereignissen; nichts an dem Tag, keine Zeile).

### Chat-Befehle

Mit `chat.commands.enabled: true` liest `ccstream run` den Chat (EventSub über
WebSocket, Token-Scope `user:read:chat`) und beantwortet feste Befehle:
`!help`, `!about`, `!project`, `!pr`, `!commit`, `!cheer` (löst `viewer.cheered` aus, keine
Antwort), `!attack` (löst `viewer.attacked` aus, keine Antwort; je Nutzer alle 10 Sekunden,
insgesamt höchstens eines pro Sekunde, Überzählige werden still verworfen) und `!feedback <Text>` (eine JSON-Zeile in `<state_dir>/feedback.ndjson`,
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
    allow: [help, about, project, pr, commit, cheer, attack, feedback, bet, coins, top]
```

Gildenmünzen (`chat.coins`, Standard an, braucht `commands.enabled`): Gibt der Herold einen
`commit.pushed` oder `pr.opened` eines Projekts mit `repo` frei, öffnet er ein Wettfenster
(`window_seconds`, Standard 120; je Projekt nur eines) mit `🎲 <Label> sent new work to the trial. Will CI be
green or red? !bet green or !bet red (2 min)`. `!bet green|red` setzt `stake` Münzen (Standard 10;
neue Nutzer starten mit 100). Je Nutzer und Fenster zählt die letzte Wette; bei mehreren
Fenstern die des neuesten. Antwort nur auf die erste Wette eines Nutzers und höchstens alle 15 Sekunden
(`Bets are in: N for green, M for red.`); ohne Fenster still, höchstens alle 60 Sekunden ein Hinweis.
Beim nächsten `ci.finished` des Projekts (binnen 30 Minuten nach Fensteröffnung) bekommen die Gewinner
einen gleichen Anteil der Einsätze der Verlierer (abgerundet, mindestens +5; verlor niemand, +5 für alle),
die Verlierer verlieren den Einsatz: `🪙 The trial is green! 3 winners share 40 coins.` mit höchstens drei
Logins, nur in der Twitch-Login-Form und nach dem Blocklist-Scan. Ohne CI-Ergebnis verfällt das Fenster
still, nichts wird abgebucht (Einsätze liegen nur im Speicher). `!coins` antwortet `@login has N coins`
(je Nutzer 30 s, insgesamt 3 s), `!top` die besten drei (60 s). Guthaben:
`<state_dir>/coins.json` (`{version:1, balances:{<userId>:{login, coins, seen}}}`, atomar, 0600, höchstens
5000 Nutzer, die am längsten Inaktiven fallen zuerst). `seen` (Zeitstempel der letzten Aktivität) ist
eine Ergänzung gegenüber dem Grundformat, weil Nutzer-Ids als JSON-Schlüssel ihre Reihenfolge verlieren.
Nichts davon erreicht die Szene. Später könnten die Münzen in Twitch-Vorhersagen gespiegelt werden; das
braucht Affiliate-Status, den der Kanal noch nicht hat.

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

### Stream-Titel

Mit `chat.title.enabled: true` (und `chat.enabled: true`) setzt `ccstream run`
den Titel des Kanals auf das aktivste Projekt (`PATCH /helix/channels`, Token-Scope
`channel:manage:broadcast`). `template` enthält `{project}`, das durch das Label
aus der Konfiguration ersetzt wird, sonst kommt nie Text ins Spiel; mehr als 140
Zeichen werden am Label mit "…" gekürzt. Aktivität wie bei der Hallenregie
(Gewichte und Halbwert 45 s aus `docs/m2-renderer.md`, Regel 24), gezählt nur aus
freigegebenen Ereignissen. Gesetzt wird erst, wenn ein Projekt Aktivität ab 3 hat;
danach wechselt der Titel frühestens nach `min_minutes` (5..240, Standard 15) und
nur, wenn ein anderes Projekt führt. Bei pausiertem Gate bleibt der Titel
unverändert. Beim Beenden und Neustart bleibt der Titel unverändert. Ein Fehler 4xx (z. B.
fehlender Scope) schaltet die Funktion mit einer Warnzeile ab.

### Wartezeit bei Twitch-Fehlern

Bei Netzwerkfehler, 5xx oder 429 warten Herold, Listener (Abonnement),
Chatter-Abfrage und Titel 30 s, 60 s, 120 s ... höchstens 15 min (bei 429
mindestens bis `Ratelimit-Reset`). Der Herold behält in der Zeit seine Schlange
(höchstens 5 Zeilen, die älteste fällt zuerst heraus). Je eine Warnzeile beim
Eintritt und beim Ende; ein Erfolg setzt zurück.

### GitHub-Limit

Ist das Limit der GitHub-API erschöpft (403/429 oder weniger als 10 übrig),
pausieren die PR-Zeilen bis zum Reset, mit genau einer Warnzeile
(`github: rate limit reached, PR lines pause until HH:MM ...`); nach einer
erfolgreichen Antwort wird wieder gemeldet. Ohne `GITHUB_TOKEN` warnt der Start
einmal, dass 60 Anfragen pro Stunde nicht reichen.

### Warmer Neustart

Ein sauberes Beenden von `ccstream run` (SIGINT, SIGTERM, SIGHUP) bei offenem Gate
schreibt `state/warm.json` (`stoppedAt`, `policy`, Rechte 0600). Beim Start bleibt das
Gate offen (`gate: warm restart, stays open`), wenn die Datei höchstens 120 s alt
ist und `policy` übereinstimmt, sonst beginnt es pausiert
(`gate: starts paused (no warm file|too old|policy changed)`). `policy` ist ein
SHA-256 über `never`, `never_exact`, `blocklist` und je Projekt Pfad, `repo`,
`detail` und `sessions`. Die Datei wird beim Start immer gelöscht. Bei pausiertem
Gate, Absturz oder ungültiger Datei bleibt es pausiert.

### Statistik

Mit `chat.enabled` schreibt `ccstream run` je lokaler Stunde eine Zeile nach
`<state_dir>/stats.ndjson` (Rechte 0600), am Stundenende und beim sauberen Stopp:
`hour`, `messages`, `commands` (je Befehl), `greetings`, `lurkerGreetings`,
`uniqueChatters`, `viewersMax`, `viewersAvg`, `chattersMax`, `followers`. Nur Zahlen,
keine Namen, Ids oder Texte. Die Nachrichten werden nur gezählt; Nutzer-Ids für
`uniqueChatters` liegen nur im Speicher und werden stündlich geleert. Befehle zählen,
wenn sie gefragt wurden (auch wenn eine Wartezeit sie dann verwirft). Zuschauer: alle
`viewer_poll_minutes` Minuten `GET /helix/streams` (0 = offline); Chatter-Summe aus der
Chatterliste oder `GET /helix/chat/chatters?first=1`; Follower stündlich aus
`GET /helix/channels/followers` (`moderator:read:followers`), nur das Feld `total`.
Fehlt ein Wert, bleibt das Feld `null`.

```yaml
chat:
  stats:
    enabled: true            # Standard
    viewer_poll_minutes: 5
```

### Verlauf

`ccstream run` schreibt hinter dem Gate (also Bildschirmzeit) jedes Ereignis und jeden an einen
Client gesendeten Snapshot als eine JSON-Zeile nach `<state_dir>/history/YYYY-MM-DD.ndjson`
(lokales Datum; Ordner 0700, Dateien 0600). Gespeichert wird genau das, was der Renderer
bekommt, und nur, was gegen das `StreamEvent`-Schema gültig ist. Zeilen werden höchstens eine
Sekunde gepuffert und beim sauberen Stopp geschrieben. Jede Zeile trägt zusätzlich `shown`, die Bildschirmzeit
(Epoch-Millisekunden, zu denen das Gate das Ereignis an die Senken gab; nicht `ts`); `parseHistoryLine` liest
Ereignis und `shown` getrennt. Dateien älter als `history.keep_days`
(Standard 7) werden gelöscht. `ccstream history [YYYY-MM-DD]` zählt die Ereignisse je Typ.

```yaml
history:
  enabled: true
  keep_days: 7
```

### Tagesraid

Mit `raid.enabled` zählt `ccstream run` die zusammengeführten PRs seit `raid.starts` (lokale Uhrzeit,
Standard 08:00) gegen `raid.goal_merges` (Standard 5). Der Stand liegt in `<state_dir>/raid.json` (0600)
und kommt mit jedem Snapshot zum Renderer: eine Leiste unter dem Zielkasten ("Daily raid 2/5 merges"),
bei Erfolg eine Karte, eine Fanfare und im Chat `🏰 Daily raid complete!`. Die Abschluss-Chronik nennt das
Ergebnis. Zum Fensterwechsel beginnt der Zähler bei 0.

```yaml
raid:
  enabled: true
  goal_merges: 5
  starts: "08:00"
  label: Daily raid
```

### Herold (Stimme)

Bei großen Momenten spricht ein Herold feste englische Sätze (Ritual beginnt, Kreis hält oder bricht, Dämon
besiegt, PR gemergt, Tagesraid geschafft, Tore auf und zu; Regel 39 in `docs/m2-renderer.md`). Sprachausgabe
von [ElevenLabs](https://elevenlabs.io), Stimme "Bill". Die Sätze stehen in `web/src/audio/lines.ts`; die mp3
unter `web/public/voice/` werden mit `npm run voice:render` einmal erzeugt (Key in `.env.voice` als
`ELEVENLABS_API_KEY=...`, wird nie ausgegeben; vorhandene Dateien werden übersprungen) und sind im Repo.
`voice=0` in der Renderer-URL schaltet die Ansagen ab.

### Questbrett und Lehrlinge

Das Questbrett (Regel 40) zeigt bis zu vier offene PRs öffentlicher Projekte: gekürzter Titel aus der
GitHub-API (nach dem Scanner), Kerben je Commit, ein Siegel für das letzte CI-Ergebnis; ein Merge streicht die
Quest ab. Private Repos zeigen nichts. Die Zuschauer-Lehrlinge (Regel 41) sind kleine Figuren am Rand der
Halle, je eine für alle, die in den letzten 10 Minuten im Chat geschrieben haben (höchstens 8): Farbe aus
der Twitch-Namensfarbe oder einer festen Palette, sonst nichts: keine Namen, Texte oder Hashes im Snapshot.
`!attack` lässt ihren Lehrling zuschlagen, `!bet` eine Münze zur Waage werfen.

### Seltene Ereignisse

Drei Dinge, auf die man wartet (Regel 42): ein **legendärer Fund** (gemergter PR mit mehr als 1000 geänderten
Zeilen: goldene Truhe mitten in der Halle, Münzregen, eigene Fanfare, Herold "A legendary treasure is found!"),
eine **Serie** (5 grüne CI-Läufe in Folge in einem Projekt: Ruhm-Banner für 20 s) und die **Nachtschicht**
(erster Commit nach 23:00 oder vor 05:00 Ortszeit des Hosts, höchstens einmal pro Nacht: eine Eule landet auf
dem Fensterbrett, der Mond geht größer auf). Nur öffentliche Projekte, feste Texte. Neue Sprachdateien
entstehen mit `npm run voice:render` (vorhandene werden übersprungen).

### Erklärkarte

Alle vier Minuten (und gleich nach dem Start) zeigt der Stream 12 Sekunden lang eine Karte "What am I watching?" mit
festen Texten in drei abwechselnden Varianten: was man sieht, wo welche Arbeit stattfindet (Library, Forge,
Alchemy ...), und welche Chat-Befehle es gibt. Sie erscheint nie während Ritual, Dämon, Truhe oder Ergebniskarte.
`explain=0` in der Renderer-URL schaltet sie ab (Regel 43).

## License

MIT, see [LICENSE](LICENSE). The ElevenLabs voice lines in `web/public/voice/` are excluded, see [NOTICE](NOTICE).
