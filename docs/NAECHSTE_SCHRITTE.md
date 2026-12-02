# Nächste Schritte

Stand: 2026-12-01. M0, M1 und M2 sind abgeschlossen. Look: **03 Abenteurergilde**,
Messlatte seit 2026-12-01: ansprechend für die breite Masse (niedlich, warm,
lebendig). Als Nächstes M3 (Live-Betrieb).

## M2: Ergebnis

- `web/`: Szene in Canvas 2D (kein PixiJS), 640×360 logisch, ×2 auf 720p.
  Lead-Dokument mit Verträgen, Regie-Regeln und Art Direction:
  `docs/m2-renderer.md`.
- Aufbau: `source/` (WebSocket, Demo) → `stage/` (Regie, ohne DOM, getestet)
  → Painter `art/` (Figuren-Baukasten), `hall/` (Halle, Effekte), `hud/`.
- Ansehen: `npm run web`, dann `http://127.0.0.1:4781/?source=demo`. Gegen
  echte Daten: `ccstream replay recordings/poe2-probe.ndjson --speed 5
  --max-gap 20 --delay 0`, `ccstream resume`, Seite mit `?pace=5&project=poe2`.
  Musterbögen: `kit.html` (Figuren), `hall.html?case=busy` (Halle, Effekte).
- 275 Tests. Die Regie läuft im Test auch über die lokale Aufzeichnung.
- Bewohner-Regel: Fertige und stille Agents bleiben in der Halle (bis zu 8,
  bis zu 10 Minuten). Ohne sie war die Halle in 70 % der Bilder fast leer.
- Kevin hat ein Standbild und einen 24-Sekunden-Clip der Demo bekommen
  (2026-12-01). Rückmeldung zur Richtung steht aus.

## Werkzeuge für die Abnahme

- Headless-Chrome erreicht hier kein `http://127.0.0.1`. Zwei Wege:
  1. Playwright-MCP gegen `npm run web` (geht, auch WebSocket, auch Video per
     `MediaRecorder` und Download).
  2. `web/tools/shot.sh main "source=demo&seed=1&at=60&scale=2" /dev/shm/x.png`:
     baut ein Bundle für `file://` und macht den Screenshot; `at=<s>` rechnet
     die Demo vor. Auch für `kit` und `hall-preview`. Bild ist 807 hoch, die
     Szene liegt in den oberen 720.
- Bilder und Clips nach `/dev/shm`, `/tmp` ist fast voll.
- `npx vite` wird vom rtk-Hook falsch umgeschrieben:
  `node node_modules/vite/bin/vite.js --config web/vite.config.ts`.

## Offen aus M2

- `web/src/view.ts` nennt `CanvasRenderingContext2D`; für den Typ-Check ohne
  DOM gibt es `tests/web/dom-shim.d.ts`. Sauberer: Painter-Typen in eine
  eigene Datei.
- Feste HUD-Wörter stehen in `web/src/hud/hud.ts` (`HUD_TEXT`), nicht in
  `stage/strings.ts`.
- Schwächen laut Grafik-Agents: offenes Buch wirkt aus der Ferne wie ein
  Kästchen, Jubel-Mund kaum sichtbar, Gildenmeister ohne echte Gehanimation,
  Truhen- und Boten-Effekt klein, nur das Thema `forge`.
- Die Aufzeichnung `poe2-probe.ndjson` ist älter als die Meldung des
  Lead-Modells; dort heißt der Gildenmeister "Lead". Neu aufnehmen.

## Ton (M3, vorgezogen)

- Stand: WebAudio nur aus `FrameView`, keine Audiodateien; `web/src/audio/`,
  Klangbogen `web/sound.html`, Beschreibung und Messbefehle in `docs/ton.md`.
  Parameter `sound=off`, `music=<0..1>`, `sfx=<0..1>`.
- Gemessen: rund -21 LUFS, Spitze -4 dBTP (Ziel war -16). In OBS die
  Browserquelle um 4 bis 5 dB anheben oder `MIX.master` erhöhen.
- Ungeprüft: ob es gefällt (Kevin muss hören), Synchronität von Bild und
  Ton, Autoplay in OBS, Musik über 30 Minuten.
- Verdacht auf Störendes: Fehlschlag-Klopfen häufig, Hammer und Schwert im
  festen Takt von 0,9 s, Knister-Spitzen, Sägezahn-Fanfare.
- Aufnahmen über Playwright legen Downloads bis zum Schließen in `/tmp` ab;
  Browser nach jeder Reihe schließen. Temporäres nach
  `~/.cache/claude-tmp/cc-session-visualize-stream/` oder `/dev/shm`.

## Stream-Weg (M4, vorgezogen am 2026-12-01)

- Kevin gab am 2026-12-01 das Go für den Start ("je schneller, desto
  besser"). Seit 21:37 läuft der Test-Stream mit der Demo-Szene: Container
  `ccstream-box` (Xvfb, PulseAudio, Chromium, ffmpeg), 720p30, 4500 kbit/s,
  Ton um 5 dB angehoben (rund -17,6 LUFS). Beschreibung: `stream/README.md`.
- Start `stream/run.sh` (liest `.env`, zeigt nichts davon), Stopp
  `stream/stop.sh`, Szene tauschen: `npm run web:build`, dann
  `stream/reload.sh ccstream-box` (kein Abbruch des Encoders, belegt per
  Aufnahme).
- Offen: Zähler und Trophäen gehen beim Reload verloren (in den Snapshot
  oder `localStorage`); sanfter Vorhang vor dem Reload; Live-Quelle im
  Container (`SCENE_URL` mit `ws=`, Origin-Regel des StreamServers und
  Netzwerk klären); kein Backoff bei Twitch-Ausfall; ein Kern Dauerlast.
- Echte Sessions erst nach Probelauf mit Lecksuche.
- Chat-Bot (Kevins Wunsch vom 2026-12-01): bei PR geöffnet, PR gemergt und
  CI-Ergebnis Link im Twitch-Chat posten, nur für öffentliche Repos, hinter
  Verzögerung und Pause, gedrosselt. Weg: Helix `POST /helix/chat/messages`,
  Scope `user:write:chat`, Geräte-Anmeldung mit öffentlichem Client. Kevin
  legt die Anwendung an und schickt die Client-ID; Token nur in `.env`.
- Chat-Herold ist gemergt (PR #4) und geprüft: eine Testzeile kam am
  2026-12-01 im Chat an. Er postet nur unter `ccstream run` und nur mit
  `chat.enabled: true` in der lokalen `stream.config.yaml`. Offen: Twitch
  kann eine Nachricht mit Status 200 trotzdem verwerfen (`is_sent: false`);
  das wertet der Client noch nicht aus.
- Chat lesen (Kevins Frage vom 2026-12-01): Vorschlag an ihn, Antwort steht
  aus: Stufe 1 feste Befehle (`!project`, `!pr`, `!help`, `!cheer`), Stufe 2
  `!feedback` in eine lokale Datei, Zusammenfassung nur auf Nachfrage.
  Chat-Text steuert nie eine Session und erscheint nie als freier Text im
  Bild. Braucht eine dritte Geräte-Anmeldung mit `user:read:chat`.
- Twitch-Token (Kevin bestätigte am 2026-12-01 zweimal per Geräte-Anmeldung):
  liegt in `.env.chat` (git-ignoriert, 0600), Rechte `user:write:chat` und
  `channel:manage:broadcast`. Titel, Kategorie (Software and Game
  Development, id 1469308723) und Tags sind am 2026-12-01 per
  `PATCH /helix/channels` gesetzt. Idee: Titel je aktivem Projekt
  automatisch setzen (Text aus der Konfiguration).
- Grafik für Karten, Hausbewohner und Nacht: Regie ist fertig (Regeln 20
  bis 23), der Grafik-Fork wurde durch Kevins Abbruch gestoppt. Erst auf
  sein Wort neu starten. Rest davon: `web/src/art/critter-sprites.ts`
  (halb fertig, uncommittet, bricht `tsc -p web`).

## Offen aus M1

- `agent.finished`: Der Parser erkennt beide bekannten Enden (60 von 198
  Agents im Probelauf). Die übrigen sind fast alle Team-Agents (129); sie
  melden nur "idle", nie ein Ende. Lösung seit M3: Zeitgrenze
  `agent_quiet_seconds` (Standard 600, mit offenem Werkzeugaufruf das
  Dreifache), neue Aktivität holt den Agent zurück. 9 Agents ohne Ende sind
  keine Team-Agents und ungeklärt.
- Container-Image nie gebaut (vor dem ersten echten Stream nötig).
- `record` lieferte einmal eine leere Datei, Ursache unklar.
- GitHub-Ereignisse nur gegen eine nachgebaute API getestet.
- Ältere Transkripte (2.1.92) ohne Marker für menschliche Eingaben.

## M3: Plan (Live-Betrieb)

1. Mehrere Projekte: je Projekt eine Halle (Themen `archive` für TCG,
   `herald` für News), Regie wechselt zur Halle mit der meisten Aktivität;
   Banner an den Toren zeigen die Nachbarhallen.
2. Leerlauf ohne toten Bildschirm: Hausbewohner ohne Namensschild (Katze,
   Besen-Geist), Rückblick-Karten ("heute: 3 PRs"), Nachtstimmung.
3. Ergebniskarten groß: PR gemergt mit Titel und Zahlen, CI rot.
4. Live-Probe: `ccstream run` einen Abend lang mit freigegebener Session,
   lokal aufzeichnen (OBS oder `MediaRecorder`), Lecksuche im Bild.
5. Erledigt (Branch `m3-live`): Verzögerung im Snapshot und im HUD
   ("LIVE · 30s delay"), `ended_seconds` und `agent_quiet_seconds` in der
   Konfiguration.
6. Ton (vorgezogen aus M4, Kevin fragte am 2026-12-01 danach): siehe
   `docs/ton.md`.

## Offene Entscheidungen (Kevin)

- Detailstufe je Projekt (Vorschlag `labels`).
- Look: am 2026-12-01 "passt für den Anfang". Klingt der Ton angenehm?
  (Ich kann nur messen, nicht hören.)

## Verweise

- Auswahlseite der zehn Looks: https://claude.ai/artifact/S1XPBo6QiYN2TbTSX3HApn
- `~/Projects/.gitignore` schließt dieses Verzeichnis aus, dort nicht committet.
- Twitch-Streamschlüssel: lokal in `.env` (`TWITCH_STREAM_KEY`), von Git
  ignoriert. Nie ausgeben. Gebraucht ab M4 (OBS).

## Arbeitsweise

- Mechanische Schleifen an Sonnet-Agents (`delegieren`), Design an
  Fable-Forks, Verträge und Abnahme beim Lead.
- Nach jedem abgeschlossenen Block diese Datei aktualisieren und
  `mcp__home-kompakt__request_compact` aufrufen.
- Sehenswertes an Kevin: `SendUserFile` plus Push-Nachricht.
- Screenshots klein halten.

## Live-Betrieb seit 2026-12-01, 21:54

- Kevin hat fünf Sessions freigegeben: poe2, tcg, news, game (dopamine-game),
  stream (dieses Repo). `game` und `stream` haben keine `repo`-Zeile (private
  Repos): keine Dateinamen, keine GitHub-Ereignisse, `!project` nennt sie nicht.
  Label von `game` ist bewusst neutral ("Indie Game"); der echte Name erst nach
  Kevins Wort.
- Pipeline: tmux-Session `ccstream-run` (`node src/cli/main.ts run`), Log unter
  `~/.cache/claude-tmp/cc-session-visualize-stream/run.log`. Nach einem
  Neustart ist das Gate pausiert: `ccstream resume`.
- Box: Host-Netz, Szene `?ws=ws://127.0.0.1:4780&scale=2&project=tcg`.
  Projektwechsel ohne Abbruch: `stream/goto.sh '<url mit project=...>' ccstream-box`.
- Lecksuche vor dem Öffnen: `ccstream record <datei> --from-start` über alle
  freigegebenen Sessions (63.000 Ereignisse). Freie Zeichenketten gab es nur in
  `tool.started.file`, alle aus den drei öffentlichen Repos.
- Chat-Befehle: `!help`, `!project`, `!pr`, `!cheer`, `!feedback <Text>`.
  Feedback liegt in `state/feedback.ndjson` (lokal, 0600) und wird nie gezeigt.
- Offen: Die Halle zeigt ein Projekt (fest per URL). Nächster Schritt ist eine
  Regie, die zum aktivsten Projekt wechselt. Der Mauszeiger in meinen
  Belegbildern stammt nur vom Screenshot-Befehl; der Stream-Encoder läuft mit
  `-draw_mouse 0`. Belegbilder künftig auch mit `-draw_mouse 0` aufnehmen.

## Kevins Wünsche vom 2026-12-01, 22:05 (er: "Du bist lead ich Steuer nur Ideen bei")

- Neue Chatter begrüßen, erklären, was der Stream ist, Befehle nennen.
  In Arbeit bei `chat-herald` (erste Nachricht je Lauf, feste Zeile, `!about`).
  Später: stille Zuschauer über "Get Chatters" (braucht das Recht
  `moderator:read:chatters`, also eine neue Anmeldung).
- "Halle leer": Grafik-Fork `leben-art2` baut Hausbewohner, Karten, Nacht und
  Ambiente. Verdrahtung in `main.ts` macht der Lead.
- "Alle Projekte anzeigen": Regie (Regel 24) bei `leben-stage`; danach eine
  Projektleiste im HUD (alle Projekte mit Aktivitätslicht, aktuelle Halle
  hervorgehoben).
- Label `game` heißt jetzt "Lichtsaat" (wirkt nach Neustart von `ccstream run`).
- Erstes Zuschauer-Feedback (`state/feedback.ndjson`): Namen wie "sonnet-1"
  sind unklar. Plan: Gildennamen aus fester Liste nach Art des Agents
  (Scout, Courier, Artisan ...), Modell nur als Rang; `!about` erklärt es.

## Stand 2026-12-01, 22:20

- Live eingespielt: Director (Regel 24, zurzeit Tour-Verhalten), Begrüßung,
  `!about`, Label "Lichtsaat". Einspielen ohne Abbruch: Stand committen, in
  einem Worktree unter `~/.cache/claude-tmp/cc-session-visualize-stream/wt`
  bauen, `web/dist` per rsync übernehmen, `stream/goto.sh` oder `reload.sh`.
  So landet keine halbe Arbeit anderer Agents im Stream.
- Kevin will alle Projekte zugleich in der Halle und erkennbare Zugehörigkeit:
  Regel 26 (gemeinsame Halle, Teamfarben, Roster im HUD). Logik: `stage-logic`
  nach Regel 25. Painter (Schal in Teamfarbe, Schildrand, Roster): Grafik-Fork
  `leben-art2` nach den Hausbewohnern.
- Entschieden mit Kevin: Chat-Zeilen ohne Befehl werden nicht gelesen
  (Prompt-Injection, Token-Kosten). Es bleibt bei festen Befehlen und
  `!feedback` in die lokale Datei.

## Notizen 2026-12-01, 22:35

- Leere Halle nach Neustart von `ccstream run`: Das Gate startet immer
  pausiert (Datenschutzregel), danach kommen Ereignisse erst nach 30 s
  Verzögerung. Neustarts der Pipeline also selten und gebündelt. Idee: statt
  leerer Halle eine Pausen-Szene ("The guild is on a short break").
- Zuschauerzahlen lesbar: `GET /helix/streams?user_id=` (`viewer_count`) und
  `GET /helix/chat/chatters` (`total`). Am 2026-12-01 22:35: 1 Zuschauer,
  2 im Chat. Nicht im Bild gezeigt (kleine Zahlen wirken abschreckend).

## Speichermangel 2026-12-01, 22:49

- Der Kernel hat wegen Speichermangel Prozesse beendet: die tmux-Sessions
  `news-aggregator` und `poe2-ai-build-planner`, diese Lead-Session samt
  Teammates, und die Stream-Box (ein Neustart, kurze Unterbrechung).
- Ursache laut Kevin: die Session dopamine-game mit vielen parallelen
  Godot-Prozessen. Mitgetragen haben unsere Agents (vitest, Dev-Server,
  Playwright) und die Box (ffmpeg plus Xvfb etwa 2,4 GB).
- Gegenmaßnahmen: Box auf 3,5 GB begrenzt (`docker update`, dauerhaft in
  `stream/run.sh`). Agents nur noch mit `--pool=forks --poolOptions.forks.maxForks=2`,
  höchstens ein Browser zugleich, höchstens zwei Agents parallel.

## GitHub-Limit (2026-12-01, 22:20)

- Ohne Token erlaubt GitHub 60 Anfragen je Stunde; der Poller braucht bei drei
  Repos und 60 s Takt etwa 540. Folge: Ab etwa 21:00 kamen keine PR-Zeilen
  mehr in den Chat (TCG #35, #36, News #262 fehlen).
- Jetzt startet `ccstream run` in tmux mit `GITHUB_TOKEN="$(gh auth token)"`
  (5000 je Stunde). Der Token steht nirgends in Dateien oder Logs.
- Offen: Der Poller sollte ein erschöpftes Limit einmal als Warnung melden.

## Stand 2026-12-01, 23:10 (main nach PR #13)

- Live: gemeinsame Halle, Teamfarben, Gildennamen, Blasen, Schlaf/Träume,
  Commit-Sprüche (`!commit`), Mana erschöpft (Regel 28), Pausen-Szene
  (Regel 29), Kessel entzerrt, Begrüßung (auch stille Zuschauer).
- Einspielen: Stand committen, im Worktree
  `~/.cache/claude-tmp/cc-session-visualize-stream/wt` bauen, `web/dist` per
  rsync, `stream/reload.sh ccstream-box`. Kernänderungen brauchen einen
  Neustart von tmux `ccstream-run` mit `GITHUB_TOKEN="$(gh auth token)"`,
  danach `ccstream resume`. PR-Merge: `waitpr.sh <n>` im selben Ordner.
- Agents höchstens zwei, vitest `--pool=forks --maxWorkers=2`.
- Nächste Schritte (Lead): 1. Poller meldet erschöpftes GitHub-Limit einmal.
  2. Karten mit Teamfarben-Streifen. 3. Stream-Titel nach aktivstem Projekt
  (höchstens alle 15 min). 4. Backoff bei Twitch-Fehlern.
- Offen bei Kevin: Löschen von `scratchpad/tools/poe.head` und `poe.tail`
  unter `/tmp` (88 MB).

## Stand 2026-12-01, 23:25 (main nach PR #14)

- Neu live: GitHub-Limit-Warnung im Log, Twitch-Backoff (30 s bis 15 min),
  Ergebniskarten in Teamfarbe, warmer Neustart, `stream/navigate.sh`.
- Stream-Titel (`chat.title`) ist gebaut, aber lokal aus. Einschalten erst,
  wenn Kevin den Text gesehen hat (Vorschlag: „AI agents build software, live
  as a pixel guild | Now: {project} | Claude Code“).
- Regel von Kevin: **Stream nie neu starten** (Zuschauer gehen verloren).
  - Szene/Optik: rsync + `stream/reload.sh ccstream-box`.
  - Szenen-Adresse: `stream/navigate.sh ccstream-box <url>`, nicht neu aufsetzen.
  - Speicher der Box: `docker update`.
  - Kern: tmux `ccstream-run` neu starten. Warmer Neustart: Gate bleibt offen,
    wenn es beim Stop offen war, weniger als 120 s vergehen und die
    Datenschutz-Policy (Projekte, Sessions, never, blocklist) gleich bleibt.
    Log: `gate: warm restart, stays open`. Sonst wie bisher `ccstream resume`.
  - Nur Encoder-Änderungen brauchen einen Box-Neustart: offline und nach Rückfrage.
- Nächster Schritt: Plan für Unterhaltung und Optik als Artifact, dann auf
  Kevins Entscheidung warten.

## Entscheidungen Kevin 2026-12-01, 23:35 (Plan-Artifact https://claude.ai/artifact/XXg5fHCUNh2TXS5YV4scbk)

- Stream-Titel ist an (`chat.title.enabled: true` lokal), geprüft auf Twitch.
- Jetzt bauen: Etappe 1 (Regeln 30–32: Menge ordnen, Ticker nie leer, Tore auf/zu
  plus Tageschronik, Kurznamen) und Etappe 2 (Regeln 33–35: Bosskampf, Kamera, Ränge).
- Bosskampf: bei **jedem** roten CI auslösen; `!attack` als sichtbare
  Zuschauer-Aktion animieren (Geschoss in der Halle, ohne Namen).
- Besucher (U2): nur Farbe und „Reisender“, keine Twitch-Namen im Bild.
- Wetten (U3): Gildenmünzen und Twitch-Vorhersagen. Twitch-Vorhersagen gehen erst
  mit Affiliate-Status (broadcaster_type ist leer); bis dahin nur Münzen.
- Musik (O6): ja, direkt einbauen (−23 LUFS, leiser bei Effekten).
- poe.head/poe.tail unter /tmp gelöscht.

## Einspielen ab PR #17

- `stream/deploy-live.sh web|core|all` (aus main heraus): baut die Szene im Worktree
  und lädt die Box-Seite neu, oder startet die Pipeline warm neu. Box und Encoder
  bleiben unberührt. `core` bricht ab, wenn src/ nicht origin/main entspricht.
- Warmer Neustart behält die Gilde: Snapshot und Aliase werden beim Stop gesichert
  und sofort wieder ausgeliefert, also keine leere Halle mehr.
- Feierabend: `node src/cli/main.ts closing` (Figuren gehen hinaus, Chronik in
  Szene und Chat). Weiter geht es mit `resume`.

## Wunsch Kevin 2026-12-02: Fantasy-Anime-Stil (später)

- Kevin fände einen Fantasy-Anime-Look insgesamt cooler als den jetzigen Pixel-Stil.
- Erst später, und zuerst nur Mockups (Halle, Figuren, Fehlerteufel) zur Auswahl,
  nichts umbauen, bevor er einen Entwurf gewählt hat.

## Idee Kevin 2026-12-02: Cross-Streaming auf TikTok (analysiert)

- Twitch erlaubt Simulcast (Kevin ist kein Affiliate), aber keinen kombinierten Chat im Twitch-Bild.
- TikTok LIVE per Encoder braucht 18+, etwa 1000 Follower und einen RTMP-Key, den TikTok
  nicht jedem gibt (Key oft pro Session neu). Live-Kommentare nur über inoffizielle Scraper,
  also keine Chat-Befehle von TikTok.
- Format 9:16: eigenes Hochkant-Layout nötig (Halle-Ausschnitt plus HUD gestapelt), zweite Kodierung.
- Empfehlung: zuerst automatische Hochkant-Clips (Bosskampf, Merge, Chronik, 20–30 s),
  die Kevin selbst hochlädt. Live-Simulcast erst mit Key, dann Hochkant-Layout und zweiter Ausgang.

## Stand 2026-12-02, 07:00 (main nach PR #20)

- Live seit 2026-12-01 abends, ohne Unterbrechung: Etappe 1+2 (Regeln 30–35),
  Gildenmünzen (`!bet !coins !top`), Tavernenmusik (Regel 36, Mix −22,4 LUFS),
  Stream-Titel an, warmer Neustart mit Snapshot/Aliasen. Fehlerteufel = Kobold (Kevin).
- Kevin: "Du bist der Lead, ich steuer nur Ideen bei und lege notfalls Veto ein."
- Läuft: Agent `kern2` baut anonyme Statistik (Branch `m16-statistik`):
  `state/stats.ndjson` pro Stunde, CLI `ccstream stats`. Danach: PR, mergen,
  `stream/deploy-live.sh core`. Diese Notizen mit in den PR.
- Danach: Hochkant-Clips (9:16, 20–30 s) für TikTok von Bosskampf, Merge, Chronik.
  Dann Anime-Mockups als Artifact (nur Entwürfe).
- Nachts: 1 Zuschauer, 2 im Chat, 24 Follower; Chat-Aktivität war nicht protokolliert.

## Stand 2026-12-02, 07:35 (PR Hochkant-Clips)

- Statistik live (PR #21). Erste Zeile 08:00, `node src/cli/main.ts stats`.
- Ausfall ca. 07:18–07:22: ein Clip-Puffer (zweites ffmpeg) in der Box, Xvfb wurde gekillt,
  dann Neustart-Schleife wegen alter X99-Sperre. Box neu erstellt mit
  `BOX_NETWORK=host SCENE_URL='http://127.0.0.1:4781/index.html?ws=ws://127.0.0.1:4780&scale=2' bash stream/run.sh`.
  Regel: nie Zusatzprozesse in der Box.
- Clips v2: Ringpuffer über `-f tee` des bestehenden Encoders nach `/dev/shm/ccstream-clipbuf`,
  Schnitt auf dem Host (`stream/clip.sh`), Layout 9:16 mit Zoom oben. Wirkt erst nach
  Image-Neubau und Box-Neuerstellung: beim nächsten ohnehin nötigen Neustart einspielen
  (`docker build -t ccstream-box -f stream/Dockerfile .`, dann Befehl oben). Bis dahin ist
  `clip.sh` harmlos (keine Segmente, Exit 3).
- Anime-Mockups (CSS/SVG, Artifact THPf84qivELYs1DNuqgCT6): Kevin "mega scheiße", verworfen.
  Nächster Versuch nur im echten Renderer: eine Figur im Anime-Pixelstil hinter `?style=anime`, Screenshot zeigen. Niedrige Priorität.
- Kevin: Hochkant-Clips "arschlangweilig"; erst den Stream grundsätzlich spannender machen, Clips folgen daraus.
  Plan: https://claude.ai/artifact/DakpAgridrkXFUuP1XfX2H (Kurzclip-Plan: https://claude.ai/artifact/KicYEhZ9ohCj5e6XiAupTK).
  Reihenfolge: S1 Verlauf + Abfilm-Puffer raus (kern2, Branch m18-verlauf) → S2 Ritual (ci.started mit Zahl
  der Prüfungen, Runenkreis, Waage für !bet, Spannungsmusik) → Kevin schaut live → S3 Dämon wächst + Tagesraid
  → S4 Questbrett + Zuschauer-Lehrlinge (nur Farbe) → S5 gerenderte Kurzclips.
  Offen bei Kevin: Herold-Stimme synthetisch oder seine; ob er selbst auftaucht.
- Herold-Stimme: ElevenLabs, Key in `.env.voice` (gitignored, nie ausgeben; Kevin soll ihn rotieren, stand im Chat).
  Kevin: Englisch, Favorit "Bill" (pqHfZKP75CvOlQylNhV4), sucht noch selbst. Plan: Sätze als feste Vorlagen
  einmal vorab rendern (eleven_multilingual_v2), als Assets in web/, Voice-ID konfigurierbar. Nach dem Ritual.
- 07:52 Ritual live (PR #24, Regel 37). Deploy-Reihenfolge bei Vertragsänderungen: erst `deploy-live.sh web`, dann `core`.
  Läuft: kern2 S3 (Dämon wächst, Tagesraid), Branch m20-raid. Danach Herold-Ansagen (ElevenLabs, Bill).
- 08:00 S3 live (PR #25): Dämon wächst (30/60/180 min), Tagesraid lokal an (Ziel 3 Merges ab 08:00).
  Kevin: Herold bleibt Bill (pqHfZKP75CvOlQylNhV4), Englisch; weibliche Standardstimmen gefielen nicht,
  Bibliotheksstimmen brauchen Bezahl-Abo. Gratis-Tier: "Voice: ElevenLabs" in !about nennen.
  Nächster Schritt S3b: Herold-Ansagen. Skript erzeugt feste Sätze einmal (eleven_multilingual_v2,
  stability 0.35/style 0.45 testen) nach web/public/voice/*.mp3; Renderer spielt sie bei Ritual-Start,
  Kreis bricht, Dämon besiegt, Merge, Raid geschafft, Türen auf/zu; Ducking wie Regel 36. Key aus .env.voice.
  Danach S4 Questbrett + Zuschauer-Lehrlinge, dann S5 gerenderte Clips.
- 08:10 S3b Herold (Branch m21-herold, Regel 39): 8 Anlässe × 2 Sätze mit Bill als mp3 in web/public/voice,
  `npm run voice:render` erzeugt fehlende. 20 s Abstand, Musik duckt auf 0.4, `voice=0` schaltet ab.
- 07:23 S4 live (PR #27 Questbrett/Lehrlinge, #28 Fix: Snapshot nach erster Abfrage, Türen nur nach echter Pause).
  Brett zeigt live poe2#133 und news#268; news#283 fehlte (prüfen: Scanner verworfen?). Siegel blass.
  Offen: pr.closed-Ereignis (geschlossene PRs bleiben bis zum nächsten Snapshot). Danach S5 gerenderte Clips.
- 09:30 Spannungsplan komplett live: #29 Siegel/pr.closed, #30 seltene Ereignisse (Regel 42), #31 Ritual nach Lauf + `shown`
  im Verlauf, #32 S5 Clips (`ccstream clip --list|--at`, nur Host, nice). Probe-Clip an Kevin, wartet auf Veto.
  Nächstes: Anime-Look als Probe im Renderer hinter `?style=anime` (eine Figur zuerst, Memory mockups-in-renderer).
  Später: Clip-Automatik (Kandidaten täglich rendern); Hochladen zu TikTok nur nach Kevins OK.
- 09:35 Anime-Look endgültig verworfen (Kevin: "sieht scheiße aus"), Probe #33 zurückgenommen. Pixel-Stil bleibt.
- 09:40 Kevin: Clips vorerst NICHT automatisch rendern; nur auf Zuruf mit `ccstream clip --at`.
  Nächstes: Feinschliff (Raid-Balken-Text zu klein, Ritual-Waage wird von Figuren verdeckt).
- 11:30 Zuschauer-Analyse: https://claude.ai/artifact/Kwp3k6PHDFVpmhVwBuPYJS (Quellen im Scratchpad zuschauer/).
  Stand: 24 Follower, 0–3 Zuschauer, Platz 48/92 in Software and Game Development; Science & Technology: Platz 13 mit 3.
  Läuft: kern2 Erklärkarte (Regel 43, Branch m31-erklaerkarte). Ziel 4 Wochen: Affiliate (50 Follower, Ø 3 Zuschauer).
  Offen bei Kevin: Clip-Konten/Freigabe, Vorstellung auf Reddit/HN/X unter seinem Namen, Mikro-Termin, Repo öffentlich.
  Danach: Kategorie-Test eine Woche (erst nach den Clips, damit trennbar), Kanaltexte/Titel schärfen.
- 11:35 Kevin: Zuschauer-Maßnahmen erst vorstellen, dann umsetzen. Erklärkarte (m31) NICHT mergen/einspielen, erst Screenshots zeigen und OK abwarten.
- 11:40 Kevin OK für Erklärkarte + fi-Fix: "mach einfach, aber so dass ich möglichst wenig involviert werden muss". Ab jetzt nur noch fragen, was sein Konto/seinen Namen braucht.
- 11:50 PR #36 live (Erklärkarte + fi-Fix). Kategorie-Test gestartet: Science & Technology (509670) ab 2026-12-02 11:50 für eine Woche, Vergleich über state/stats.ndjson gegen die Woche davor. Clips warten auf Kevins Konten, daher Test vorgezogen. Zurück: game_id 1469308723.
- 12:00 Kevin: Clips -> TikTok + YT Shorts (er legt Konten an und lädt hoch, ich lege täglich Clip + Text in recordings/clips/ bereit). Keine Beiträge unter seinem Namen (Reddit/HN/X gestrichen). Repo öffentlich: ja, nach Sicherheits-Check der ganzen Historie, vor dem Umschalten melden.
- 12:20 Öffentlich: github.com/tony-stark-eth/pixel-guild-stream (bereinigte main-Historie; private Projektnamen, Linux-Name, Gmail ersetzt). Dieses Repo bleibt privat (36 PR-Refs enthalten Altdaten). Nach jedem Merge: ~/.local/share/ccstream-public/publish.sh (nur Fast-Forward, bricht bei Fund ab). Erster Tages-Clip: recordings/clips/2026-12-02_085456-demon-poe2.mp4 + .txt.
- 12:30 Kevin: vertikale Clips lassen ("interessiert niemanden"). Keine Tages-Clips, kein TikTok/Shorts. !about verlinkt jetzt das Public-Repo.
- 2026-12-02 abends: Stream auf Kevins Wunsch gestoppt, Projekt ruht. Öffentlicher Spiegel pixel-guild-stream bekommt MIT-Lizenz (ohne ElevenLabs-Stimmen).
