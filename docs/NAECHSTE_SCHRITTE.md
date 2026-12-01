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
- Status-Tafel zeigt "LIVE · delayed" ohne Sekunden (der Snapshot kennt die
  Verzögerung nicht).
- Die Aufzeichnung `poe2-probe.ndjson` ist älter als die Meldung des
  Lead-Modells; dort heißt der Gildenmeister "Lead". Neu aufnehmen.

## Offen aus M1

- `agent.finished` fehlt für die meisten Agents (14 von 201 im Probelauf),
  vermutlich Hintergrund-Agents. Der Renderer fängt es ab; im Event-Kern
  nachziehen.
- Container-Image nie gebaut (vor dem ersten echten Stream nötig).
- `record` lieferte einmal eine leere Datei, Ursache unklar.
- GitHub-Ereignisse nur gegen eine nachgebaute API getestet.
- Ältere Transkripte (2.1.92) ohne Marker für menschliche Eingaben.
- `session.ended` nach 30 Minuten ist fest verdrahtet.

## M3: Plan (Live-Betrieb)

1. Mehrere Projekte: je Projekt eine Halle (Themen `archive` für TCG,
   `herald` für News), Regie wechselt zur Halle mit der meisten Aktivität;
   Banner an den Toren zeigen die Nachbarhallen.
2. Leerlauf ohne toten Bildschirm: Hausbewohner ohne Namensschild (Katze,
   Besen-Geist), Rückblick-Karten ("heute: 3 PRs"), Nachtstimmung.
3. Ergebniskarten groß: PR gemergt mit Titel und Zahlen, CI rot.
4. Live-Probe: `ccstream run` einen Abend lang mit freigegebener Session,
   lokal aufzeichnen (OBS oder `MediaRecorder`), Lecksuche im Bild.
5. Event-Kern: `agent.finished` für Hintergrund-Agents, Verzögerung im
   Snapshot, `endedSeconds` in die Konfiguration.

## Offene Entscheidungen (Kevin)

- Detailstufe je Projekt (Vorschlag `labels`).
- Gefällt die Richtung des Looks nach dem Clip, oder verspielter/edler?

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
