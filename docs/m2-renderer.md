# M2: Renderer im Gilden-Look

Lead-Dokument. Verträge im Code: `web/src/view.ts`, `web/src/layout.ts`,
`web/src/art/palette.ts`, `web/src/stage/api.ts`. Referenzbild:
`docs/visual-proposals/mockups/03-abenteurergilde.svg`.

## 1. Entscheidungen

- **Canvas 2D statt PixiJS.** Die Szene ist Pixelgrafik auf 640×360 mit unter
  hundert Sprites. Canvas 2D reicht dafür, läuft ohne GPU im Headless-Browser
  (Screenshots für die Abnahme) und hat keine Laufzeit-Abhängigkeit. Die
  Painter hängen nur an `FrameView`; ein späterer Wechsel bleibt möglich.
- **Zwei Ebenen.** Welt-Ebene 640×360, ohne Glättung ganzzahlig vergrößert
  (2 → 1280×720). Darüber eine Text-Ebene in Ausgabeauflösung für scharfe
  Schrift (Namensschilder, HUD).
- **Grafik als Daten.** Figuren und Requisiten sind Rechtecklisten auf dem
  Pixelraster mit Palettenschlüsseln, beim Start in Canvas-Atlanten gebacken.
  Keine Bilddateien, kein fremdes Asset-Paket.
- **Schrift lokal gebündelt** über `@fontsource` (OFL): Pixelify Sans für
  Schilder und HUD, Alegreya für die Titeltafel. Kein Netzabruf zur Laufzeit.
- **Sprache der Szene: Englisch**, alle Texte in `web/src/stage/strings.ts`.
- **Zeitbasis ist die Ankunft**, nicht der Zeitstempel im Ereignis. Die Regie
  rechnet mit festem Schritt (1/30 s); damit sind Bilder reproduzierbar.

## 2. Aufbau

```
EventSource ──StreamEvent──► Stage ──FrameView──► Painter ──► Canvas
(ws | demo)                  (stage/)             (art/, hall/, hud/)
```

| Pfad | Inhalt | DOM |
|---|---|---|
| `web/src/source/ws.ts` | WebSocket-Client, prüft jedes Ereignis mit `StreamEvent.safeParse`, verbindet neu | ja |
| `web/src/source/demo.ts` | erfundene Session aus einem Zufallsgenerator mit Seed | nein |
| `web/src/stage/` | Regie: Ereignisse → Figuren, Wege, Effekte, HUD-Werte | nein |
| `web/src/art/` | Figuren-Baukasten, `drawFigure` | ja |
| `web/src/hall/` | Halle, Stationen, Effekte | ja |
| `web/src/hud/` | Titel, Ticker, Zähler, Schilder, Sprechblasen, Pausenvorhang | ja |
| `web/src/main.ts`, `web/index.html` | Verdrahtung, Bildschleife | ja |
| `web/kit.html`, `web/hall.html` | Musterbögen für die Abnahme | ja |

URL-Parameter von `index.html`: `source=ws|demo` (Standard `ws`),
`ws=ws://127.0.0.1:4780`, `project=<id>`, `pace=<n>`, `seed=<n>`, `scale=<n>`,
`at=<sekunden>` (rechnet die Demo bis dahin vor, malt ein Bild, setzt
`document.title = "ready"`; für Screenshots).

## 3. Was die Szene zeigen darf

Der Renderer bekommt nur `StreamEvent`. Daraus folgt, was im Bild Text sein
kann:

- Projektname und Ziele: aus der Konfiguration.
- Namensschild: `AgentRef` (`sonnet-3`); beim Lead die Modellfamilie (`Fable`).
- Dateiname in der Sprechblase: nur `tool.started.file` (verfolgte Datei eines
  öffentlichen Repos).
- PR-Nummer, PR-Titel, Branch: aus der GitHub-API.
- Alles andere sind Zähler und feste Sätze aus `strings.ts`.

Das Referenzbild zeigt Dinge, die es nicht gibt (Auftragstext, Testzahlen).
Die werden nicht nachgebaut.

## 4. Regie-Regeln

Station und Gegenstand je Werkzeugart: `STATION_FOR_TOOL`, `ITEM_FOR_TOOL`.

1. **Auftritt.** Das erste Ereignis eines Agents lässt ihn an der Tür
   erscheinen (Einblenden, `poof`). Ein Agent aus dem Snapshot steht sofort an
   seinem Platz. Unbekannter Agent in einem Ereignis: anlegen, Modell aus dem
   Präfix der Referenz, Art `general`.
2. **Übergabe.** Ein neuer Agent mit `parent` geht zuerst zum Pult
   (`desk.slots[1]`), nimmt eine Schriftrolle (`carry`, 0,6 s) und geht dann
   an die Arbeit. Kommen mehr als drei Agents in zwei Sekunden, machen nur die
   ersten drei den Umweg.
3. **Arbeit.** `tool.started` setzt das Ziel: freier Platz der Station. Unterwegs
   gewinnt das jüngste Ziel. Angekommen: Pose `work` mit Gegenstand, mindestens
   3 s, auch wenn `tool.finished` schon da ist. Ein weiterer Aufruf an derselben
   Station verlängert nur. Während der Mindestzeit wird höchstens ein nächstes
   Ziel vorgemerkt (das jüngste).
4. **Dateiname.** Trägt `tool.started` ein `file`, zeigt die Figur am Platz
   2,5 s eine `file`-Blase.
5. **Fehlschlag.** `tool.finished` mit `ok: false`: `fail`-Blase für 1 s.
   Erfolge bekommen keine Blase (zu viel Unruhe).
6. **Denken.** `thinking`: Blase `think`, Pose `think` wenn die Figur nicht
   arbeitet; Dauer 1,5 s bis 4 s.
7. **Leerlauf.** Ohne offenen Aufruf: 2 s stehen, dann geht der Lead ans Pult
   (`desk.slots[0]`). Andere ruhen: am Tisch sitzen (`sit`), sonst an einem
   `REST`-Platz stehen. Ein neuer Aufruf holt sie zurück an die Arbeit.
8. **Volle Station.** Sind alle Plätze belegt, wird der Agent nicht gezeichnet
   und zählt als `overflow` der Station (Schild zeigt `+N`).
9. **Menge.** Höchstens 16 Figuren im Bild. Vorrang: Leads, Agents mit offenem
   Aufruf, dann die zuletzt aktiven, Bewohner zuletzt. Der Rest steht in `hud.crowd`.
10. **Bewohner statt Abgang.** Die Halle soll bewohnt wirken (Messung am
    Probelauf: sonst sind 70 % der Bilder fast leer). `agent.finished`: zum
    Pult, `ok`- oder `fail`-Blase, danach ruht die Figur als Bewohner (Regel 7).
    Ebenso, wer 90 s (geteilt durch `pace`) ohne Ereignis und ohne offenen
    Aufruf ist, oder 15 Minuten (geteilt durch `pace`) mit offenem Aufruf.
    Bewohner gehen erst zur Tür, wenn es mehr als 8 sind (der älteste zuerst)
    oder nach 10 Minuten Ruhe (geteilt durch `pace`). Ein Ereignis für einen
    Bewohner macht ihn wieder zum Arbeiter. Grund für die Fristen:
    `agent.finished` fehlt in echten Daten oft (14 von 201).
11. **Nachricht.** `message.sent`: Effekt `courier` vom Absender zum Empfänger;
    ohne Empfänger zur Tür. Ist der Absender nicht im Bild: kein Effekt.
12. **Auftrag.** `order.received`: Effekt `order`, `hall.notes` plus eins
    (höchstens 6, dann fällt der älteste weg); der Lead geht zum Brett, steht
    1,5 s, geht zurück.
13. **Verdichtung.** `context.compacted`: Lead geht ans Pult, `meditate` 4 s.
14. **GitHub.** `commit.pushed` und `pr.opened`: Effekt `cart` mit Aufschrift
    (`3 commits`, `PR #12`). `pr.merged`: Effekt `chest`, `hall.trophies` plus
    eins, alle jubeln 1,5 s. `ci.finished`: `fanfare` (alle jubeln 1,5 s) oder
    `alarm`.
15. **Ruhe.** `session.idle`: `hall.idle`, alle ohne Aufruf setzen sich.
    `session.active` hebt das auf. `session.ended`: alle gehen ab.
16. **Pause.** `gate.paused`, Snapshot mit `paused: true` oder Verbindungs­abbruch:
    Halle sofort leeren (keine Abgangs-Animation), Status `paused` oder
    `offline`; das HUD zeigt den Vorhang. `gate.resumed`: auf den Snapshot
    warten.
17. **Snapshot.** Abgleich: fehlende Agents anlegen, nicht mehr genannte
    entfernen, Projekt und Ziele übernehmen.
18. **Ticker.** Nur Bemerkenswertes: Auftritt und Abgang von Agents, Auftrag,
    Verdichtung, Commits, PR geöffnet und gemergt (mit Titel), CI, Pause.
    Werkzeugaufrufe nur, wenn sie einen Dateinamen tragen, und höchstens eine
    Zeile je 3 s. Uhrzeit aus dem Zeitstempel des Ereignisses.
19. **Zähler.** `Deeds` (beendete Werkzeugaufrufe), `Agents` (aufgetreten),
    `Commits`, `PRs` (gemergt).
20. **Karte (M3).** Höchstens eine `card` zur Zeit. `pr.merged`: Karte
    `merged`, 8 s, Überschrift fest, `title` = `#<nummer> <titel>` (auf 60
    Zeichen gekürzt; ohne Titel nur `#<nummer>`), Zahlen `added`, `removed`,
    `files`, soweit das Ereignis sie trägt. `ci.finished` mit `ok: false`:
    Karte `failed`, 6 s, `title` = `PR #<nummer>` wenn bekannt, sonst keiner;
    keine Zahlen. Kommt ein Ereignis, während eine Karte steht, wartet es in
    einer Schlange (höchstens 3, weitere fallen weg; `merged` verdrängt eine
    wartende `failed` nicht). Die Effekte `chest` und `alarm` bleiben. Pause
    leert Karte und Schlange.
21. **Rückblick (M3).** Ist die Halle 45 s (geteilt durch `pace`) in Ruhe
    (`hall.idle`) und keine Karte steht, erscheint die Karte `recap`, 10 s,
    danach alle 90 s wieder, solange die Ruhe dauert. Inhalt: die vier Zähler
    aus Regel 19. Sie erscheint nur, wenn mindestens ein Zähler größer als 0
    ist. Im Demo-Modus und live gleich.
22. **Hausbewohner (M3).** Die Katze ist immer da, außer in der Pause. Bei
    Arbeit schläft sie am Kamin (ein fester Punkt nahe `kitchen`, den niemand
    sonst belegt). Ist die Halle 20 s in Ruhe, steht sie auf und streift:
    Ziel aus einer festen Liste von Punkten auf dem Boden, dort 4 bis 10 s
    `sit` oder `look`, dann weiter; Tempo 40 % von `WALK_SPEED`. Kehrt Arbeit
    zurück, geht sie zum Kamin und schläft. Der Besen-Geist (`wisp`) erscheint
    nach 30 s Ruhe mit `poof` an der Tür, fegt in Bahnen über den Boden
    (`sweep`, 30 % Tempo) und verschwindet mit `poof`, sobald ein Agent ein
    Werkzeug nutzt. Die Eule sitzt im Turmfenster, solange `night` über 0,5
    liegt (`alpha` blendet). Hausbewohner zählen nirgends mit, verdrängen
    keine Figur und erzeugen keine Ticker-Zeile.
23. **Nacht (M3).** `hall.night` steigt in der Ruhe über 120 s (geteilt durch
    `pace`) linear von 0 auf 1, beginnend 20 s nach Beginn der Ruhe. Bei
    Arbeit fällt es in 3 s auf 0. In der Pause bleibt der Wert stehen.

Bewegung: geradlinig zum Ziel mit `WALK_SPEED`, y bleibt im Boden. Kein
Ausweichen; die Tiefe regelt die Sortierung nach y.

## 5. Art Direction

- **Messlatte (Kevin, 2026-12-01): ansprechend für die breite Masse.** Das
  Referenzbild ist die Idee, nicht die Qualität. Ziel ist eine gemütliche,
  liebevolle Pixelszene, bei der man gern zusieht, auch ohne zu wissen, was
  ein Agent ist:
  - **Niedliche Figuren:** Chibi-Proportion (Kopf rund 40 % der Höhe), große
    Augen mit Glanzpunkt, runde Formen statt Klötze, Schattenstufe und
    Lichtkante an jeder Fläche. Bewegung mit Schwung: Hüpfer im Laufzyklus,
    Ausholen und Nachfedern bei der Arbeit, Atmen im Stand.
  - **Licht macht die Stimmung:** dunkle, warme Halle mit Lichtinseln um
    Fackeln, Esse, Kessel und Kristallkugel. Lichtebene über Halle und
    Figuren (Abdunkeln plus additiver Schein, in `drawHallFront`), Vignette,
    Staub im Licht, Funken, Dampf.
  - **Tiefe und Material:** Wand und Boden mit Struktur (Fugen, Maserung,
    Dithering, Glanzlichter), Schlagschatten unter Requisiten, Balken und
    Bögen im Vordergrund.
  - **Kleine Geschichten:** schlafende Katze am Feuer, Rabe am Fenster, der
    den Kopf dreht, tropfende Kerzen, blubbernde Flaschen. Ständig bewegt
    sich irgendwo etwas Kleines.
  - **Farbe:** satt und warm, klare Akzentfarben je Station, damit ein
    Standbild als Vorschaubild taugt.
- **Anmutung:** 16-Bit-Gildenhalle von der Seite, warmes Fackellicht auf
  violettgrauem Stein, Holzboden. Harte Pixelkanten; Verläufe nur als
  Lichtschein in wenigen Stufen.
- **Raster:** alles in ganzen logischen Pixeln. Konturen 1 px in `ink` nur wo
  nötig (Figuren gegen den Boden), sonst Flächen mit einer Schattenstufe.
- **Figur:** Rahmen 32×48, Füße bei (16, 46). Kopf etwa 10×9, Rumpf 12×14,
  Beine 7 hoch; Hüte dürfen bis an den Rahmen. Lesbar auf 720p: zwei Augen,
  keine weiteren Gesichtszüge.
  - Tunika = Modellfamilie (`TUNIC`), Hut = Art des Agents, Gegenstand = Arbeit.
  - Hüte: `general` Stirnband oder Kappe, `explore` Kapuze, `plan`
    Gelehrtenkappe, `fetch` Botenhut mit Feder, `fork` kleiner Zauberhut,
    `custom` vier Abenteurerhüte nach `variant`.
  - Gildenmeister: eigene Figur, größer (bis 44 hoch im selben Rahmen), Robe in
    der Tunikafarbe des Modells, Spitzhut mit Stern, Bart, Stab mit Lichtkugel.
  - Posen laut `Pose`; `walk` vier Bilder, `work` zwei bis vier je Gegenstand.
    Blick nach links durch Spiegeln.
- **Halle:** Stationen laut `layout.ts`, von links: Tor (Ankunft), Bibliothek,
  Auftragsbrett, Pult mit Teppich und Banner, langer Tisch, Schmiede mit Esse
  und Amboss, Alchemieküche mit Regal und Kessel, Übungspuppe, Rabenfenster
  mit Kristallkugel, Tor mit Karren und Truhe. Vier Fackeln. Trophäenreihe oben.
- **Lebendigkeit:** Feuer, Fackeln, Kessel und Kristallkugel bewegen sich
  immer; stärker, wenn `stations[..].active > 0` (Funken am Amboss, Dampf am
  Kessel, heller Schein der Kugel). `hall.idle` dimmt die Fackeln.
- **HUD:** Pergament. Oben links Titeltafel mit Projektname und erstem Ziel,
  oben rechts Status (`LIVE`, `DEMO`), unten links Ticker mit drei Zeilen,
  unten rechts vier Zähler. Pausenvorhang: Halle abgedunkelt, Tafel
  "The guild is resting".
- **Schriftgrößen** (Ausgabe 720p): Namensschild 13 px, Stationsschild 13 px,
  Ticker 15 px, Zähler 22 px, Titel 24 px. Nichts unter 12 px.

### Leben in der Halle (M3)

- **Karten** sind der Moment, den ein Zuschauer als Clip teilt. Groß (etwa
  300×110 logische Pixel, oben mittig über der Halle, unter der Titelzeile),
  Pergament mit Siegel und Band, Überschrift in der Pixelschrift, Titel in
  der Serifenschrift, Zahlen als kleine Plaketten. `merged` golden und
  festlich, `failed` dunkelrot mit gesprungenem Siegel, `recap` ruhig wie ein
  Aushang. Einblenden 0,4 s (von oben, leichtes Nachfedern), Ausblenden 0,6 s.
  Die Karte darf Figuren verdecken, nie Titelzeile, Ticker oder Zähler.
- **Katze:** klein (etwa 14×10), eine klare Silhouette mit Schwanz; im
  Schlaf ein atmender Kringel. **Besen-Geist:** ein kleines leuchtendes
  Wesen mit Besen, leicht durchscheinend, freundlich. **Eule:** nur Kopf und
  Schultern im Fenster, blinzelt selten. Alle drei ohne Namensschild.
- **Nacht:** kein Schwarz. Blau-violette Abdunklung über der Lichtebene,
  Mond und ein paar Sterne im Fenster, Fackeln als Glut, das Kaminfeuer wird
  zur Hauptlichtquelle mit langem warmem Schein. Figuren bleiben lesbar.

## 6. Abnahme

- `npm run check` grün (Typen für `src`, `tests`, `web`; Tests).
- `web/kit.html`: alle Figuren, Hüte, Gegenstände, Posen auf einem Bogen.
- `index.html?source=demo&seed=1&at=60`: gleiches Bild bei jedem Lauf.
- Zehn Minuten Wiederholung von `recordings/poe2-probe.ndjson` ohne Fehler in
  der Konsole, höchstens 16 Figuren, kein freier Text im Bild.


## Regel 24: Hallenwechsel (Regie)

Der Director (`web/src/stage/api.ts`) hält je Projekt eine Stage und zeigt genau
eine davon. Alle Stages laufen immer mit; ein Wechsel zeigt also sofort den
richtigen Stand.

- **Aktivität je Projekt:** Jedes Ereignis mit `project` zählt mit Gewicht:
  `tool.started` 1, `thinking` 0,3, `agent.spawned` 2, `commit.pushed` 2,
  `order.received` 3, `ci.finished` 3, `pr.opened` 4, `pr.merged` 8, alles
  andere 0. Die Summe halbiert sich alle 45 s.
- **Erste Halle:** das Projekt des ersten Ereignisses mit Gewicht über 0; bei
  einem Snapshot ohne solche Ereignisse das erste Projekt des Snapshots.
- **Wechsel nach Aktivität:** frühestens nach 60 s in einer Halle, wenn ein
  anderes Projekt mindestens `2 × aktuelle Aktivität + 3` hat.
- **Leere Halle:** liegt die aktuelle Aktivität unter 1 und ein anderes Projekt
  bei mindestens 3, genügen 20 s Verweildauer.
- **Rundgang:** nach 300 s geht es zum aktivsten anderen Projekt mit mindestens
  3; gibt es keines, bleibt die Halle.
- **Kein Wechsel**, solange die aktuelle Halle eine Karte zeigt (`card`), der
  Link nicht `live` ist oder ein Vorhang läuft.
- **Vorhang:** 0,5 s zu, Tausch bei geschlossenem Vorhang, 0,5 s auf
  (`FrameView.curtain`). Der Vorhang deckt Halle und Beschriftungen, das HUD
  bleibt sichtbar und wechselt beim Tausch.
- **Ton:** Beim Tausch entstehen keine Töne für Dinge, die in der neuen Halle
  schon da waren. Die Klangfläche darf weich wechseln.
- **`pace`** teilt alle Zeiten dieser Regel. **`project=<id>`** in der URL
  schaltet die Regie ab (eine Halle, wie bisher).
- Gleichstand entscheidet die Reihenfolge der Projekte im Snapshot, sonst die
  Reihenfolge des ersten Auftretens. Kein Zufall in der Regie.

## Regel 25: Gildennamen und sprechende Blasen

Anlass: erstes Zuschauer-Feedback ("Sonnet names a little bit ambiguous?") und
Kevins Wunsch, dass die Blasen etwas zeigen. Alles hier kommt aus festen Listen
in `web/src/stage/strings.ts`; kein Text aus einem Ereignis.

- **Namensschild:** `<Klasse> <Name>`, höchstens 16 Zeichen. Klasse nach `kind`
  des Agents: explore → Scout, fetch → Courier, general → Artisan, custom →
  Adept, unbekannt → Helper. Der Lead heißt "Guildmaster". Name aus einer
  festen Liste von mindestens 40 kurzen Fantasienamen (höchstens 7 Zeichen),
  deterministisch aus Seed, Session und Agent; zwei Figuren in der Halle
  tragen möglichst nicht denselben Namen.
- **Modell als Rang:** nur in den Tickerzeilen, z. B. "Scout Mira (Sonnet)
  joined the guild". Das Schild bleibt kurz.
- **Blase `say`:** feste Sätze, höchstens 22 Zeichen, mehrere Varianten je
  Anlass, Auswahl über den Stage-Zufall:
  - `tool.started` ohne Dateiname: Satz zur Art des Werkzeugs (lesen, suchen,
    schreiben, testen, ausführen, bauen, Container, Web, Git, delegieren,
    sonst), z. B. "Reading the scrolls", "To the trials!", "Forging code".
  - `thinking`: in einem von drei Fällen ein Gedanke ("Hmm...", "What if...",
    "Aha!") statt der Punkte.
  - Ankunft eines Agents: Gruß ("Reporting in!"). Lead beim Delegieren:
    "I need a hand!". Empfänger von `message.sent`: "A message!".
- **Maß:** je Figur höchstens eine `say`-Blase alle 6 s, Dauer 2,5 s; in der
  Halle höchstens drei `say`-Blasen zugleich. Rang: `ok`/`fail` vor `file`
  vor `say` vor `think`.
- Die Blase wird wie `file` gemalt (Text in der Blase), nur ohne Datei-Symbol.
- **Commit-Sprüche:** Bei `commit.pushed` sagt die Figur, die am Tor (Station
  `gate`) arbeitet, sonst der Lead des Projekts, eine `say`-Blase mit einem
  Eintrag aus `COMMIT_JOKES_SHORT` (`src/fun/commit-jokes.ts`, die einzige
  Textquelle außerhalb von `strings.ts`). Stage-Zufall, nie zweimal derselbe
  hintereinander, Maße und Rang wie `say`, nur 3,5 s lang.

## Regel 26: Gemeinsame Halle

Kevin am 2026-12-01: "Nur ein Projekt in der Halle zu wenig?" und "es sollte
ersichtlich sein zu welchem Projekt die Figuren gehören". Die gemeinsame Halle
ist ab jetzt der Standard; die Tour (Regel 24) bleibt als `mode=tour`.

- **Eine Stage für alle Projekte** (`StageOptions.shared`). Ereignisse aller
  Projekte werden inszeniert. `StageMemory.project` ist dann `"*"`.
- **Teams:** Jedes Projekt bekommt einen Index in der Reihenfolge des
  Snapshots, sonst des ersten Auftretens (`RosterEntry.team`, modulo
  `TEAM_COLOURS`). Jede Figur trägt `ActorView.team`.
- **Erkennbarkeit:** Der Painter malt Schal oder Umhang in der Teamfarbe und
  einen farbigen Rand am Namensschild. Der Lead einer Session trägt als
  Schild das **Label seines Projekts** (höchstens 20 Zeichen, sonst mit "…"
  gekürzt), nicht "Guildmaster". Agents behalten ihren Gildennamen (Regel 25).
- **Plätze der Leads:** bis zu sechs feste Plätze (`layout.ts`), der erste am
  Schreibtisch wie bisher, die weiteren an gut sichtbaren Stellen im
  vorderen Bereich. Agents eines Leads erscheinen an der Tür und melden sich
  bei ihrem Lead.
- **HUD:** Titel ist fest "Adventurers' Guild". `HudView.roster` listet alle
  Projekte mit Farbe, Label, Aktivitätslicht und Zahl der Figuren. Aktivität
  wie in Regel 24 (gleiche Gewichte, Halbwert 45 s); Stufen: unter 1 → 0,
  unter 5 → 1, unter 15 → 2, sonst 3. Ziele aller Projekte, nach Datum.
  Zähler sind Summen über alle Projekte.
- **Ticker und Karten** tragen `team`; die Karte nennt das Projekt im
  `heading` ("Quest complete · TCG Scanner").
- **Gedränge:** höchstens 18 gezeichnete Figuren. Jeder Lead ist immer zu
  sehen; die übrigen Plätze werden reihum auf die Teams verteilt, der Rest
  zählt in `crowd`.
- **Director:** `mode: "shared"` (Standard) hält genau eine geteilte Stage,
  ohne Vorhang. `mode: "tour"` und `project=<id>` verhalten sich wie bisher.
  In `main.ts`: URL-Parameter `mode=tour`.
- Kein neuer Text aus Ereignissen: Labels kommen aus der Konfiguration.

## Regel 27: Schlaf und Träume

Kevin am 2026-12-01: "idle agents schlafen lassen im Video mit textblasen als
träume? Bzw wenn ich sessions pausiere schlafen lassen?"

- **Wann schläft eine Figur?**
  - Alle Figuren einer Session nach `session.idle` (Kevin hat die Session
    angehalten oder sie wartet auf ihn). Sie wachen beim nächsten Ereignis
    dieser Session auf (`thinking`, `tool.started`, `order.received`, ...).
  - Eine einzelne Figur ohne offenen Aufruf, die 90 s nichts getan hat
    (Ruhe nach Regel 10 eingeschlossen).
- **Wo?** An Ort und Stelle; wer sitzt, schläft sitzend. Ein Lead schläft an
  seinem Platz. Keine Wege nur zum Schlafen.
- **Pose `sleep`:** Kopf gesenkt, langsames Atmen (Phase 4 s), ab und zu ein
  kleines "z", das aufsteigt. Gemalt im Figuren-Painter.
- **Blase `dream`:** Wolke mit festem Satz aus `strings.ts` (höchstens 22
  Zeichen, mindestens 20 Varianten, Stage-Zufall), z. B. "green CI forever",
  "a merge without conflicts", "infinite context", "zero flaky tests",
  "a dragon made of YAML". Je Figur höchstens ein Traum alle 25 s, Dauer 4 s;
  höchstens zwei Träume zugleich in der Halle. Rang wie `say`.
- **Aufwachen:** kurzes Strecken (0,6 s, Pose `stand`), dann weiter wie gehabt.
- **Gate pausiert oder offline:** unverändert Regel 16 (Halle leer).
- **Ton:** leises Schnarchen ist erlaubt, höchstens eine Quelle zugleich,
  sehr leise; nur wenn es sich gut einfügt.

## Regel 28: Mana erschöpft (Nutzungslimit)

Kevin am 2026-12-01: "Was passiert wenn Claude Code ins usage limit läuft und
wie können wir das humorvoll bzw unterhaltsam kompensieren?"

- **Erkennung:** Der Adapter meldet `exhausted`, wenn ein Assistant-Eintrag
  `error: "rate_limit"` trägt (`isApiErrorMessage`). Der Redactor macht daraus
  einmal je Zustand `session.exhausted`. Kein Text und keine Uhrzeit aus dem
  Eintrag. Das nächste normale Ereignis der Session beendet den Zustand.
- **Lead:** sackt erschöpft zusammen (Pose `sleep`), über ihm eine leere
  Mana-Flasche statt Traumwolke; ab und zu eine `say`-Blase aus fester Liste
  ("Out of mana...", "Need a potion", "Five more minutes").
- **Agents der Session:** gehen nacheinander in die Taverne, also zur Tür
  hinaus (Regel 10, still), höchstens einer je 2 s.
- **Halle:** Ticker "<Projekt> ran out of mana" (Label aus der Konfiguration).
  Sind alle sichtbaren Sessions erschöpft, übernehmen die Hausbewohner: Die
  Katze schläft auf dem Schreibtisch, der Besen-Geist fegt öfter, die Eule
  kommt früher. Alle 90 s eine Rückblick-Karte (Regel 21) mit den Zahlen des
  Tages.
- **Rückkehr:** Beim ersten normalen Ereignis trinkt der Lead einen Trank
  (kurzes Leuchten, `cheer` 1 s), Ticker "<Projekt> is back with full mana".
- **Chat:** einmal je Zustand und Projekt (öffentliche wie private Labels):
  "🔮 <Projekt> ran out of mana. The guild rests until it recharges."
  Höchstens eine solche Zeile je 10 Minuten.

## Regel 29: Pausen-Szene statt leerer Halle

Anlass: Nach jedem Neustart von `ccstream run` (Gate startet pausiert) und bei
jeder Pause war die Halle leer und wirkte kaputt. Kevin: "Das Video zeigt
gerade auch gar keine Figuren mehr".

- Regel 16 bleibt für die Daten: Bei Pause werden alle Figuren aus Sessions
  sofort entfernt, ohne Animation. Nichts aus der Zeit vor der Pause bleibt
  sichtbar (keine Schilder, Blasen, Karten, Tickerzeilen mit Titeln).
- **Statt Leere:** Die Halle zeigt "Gilde in der Pause":
  - Hausbewohner bleiben und werden lebhafter: Katze geht umher und schläft
    dann auf dem Schreibtisch, Besen-Geist fegt, Eule im Fenster.
  - Am Schwarzen Brett hängt ein Schild mit festem Text aus `strings.ts`:
    "Short break" und darunter "The guild returns soon".
  - Das Feuer brennt niedriger, Licht etwas wärmer und dunkler (Nacht 0,3,
    falls nicht schon dunkler).
  - Ticker: genau eine Zeile `strings.paused` ("The guild is on a short
    break"), keine anderen Zeilen.
  - HUD-Zähler und Roster bleiben sichtbar (Zahlen, Labels aus der
    Konfiguration), Roster-Aktivität auf 0.
- **offline** (Verbindung weg) sieht gleich aus, Schildtext "Be right back".
- Ton: Feuer und Raum leise weiter, keine Arbeitsgeräusche, Musik darf
  weiterlaufen.
- Rückkehr: beim ersten Snapshot nach `gate.resumed` verschwindet das Schild;
  die Figuren kommen wie gewohnt aus dem Snapshot.
- Vertrag: `HallView.pause?: "break" | "away"`; gesetzt bei `paused`
  bzw. `offline`. Der Vorhang aus Regel 16 entfällt im HUD.

## Regel 30: Ordnung im Gedränge

Anlass: Im Live-Bild drängten sich fünf Gildenmeister samt Projektschildern bei
x≈130–260, y≈200–290 (Canvas-Pixel); die rechte Hälfte blieb leer.

- **Gildentisch:** Die Leads (`kind: "lead"`, einer je Projekt) stehen
  zusammen an einem gemeinsamen Tisch. `LEAD_HOMES` (`layout.ts`) hat sechs
  Plätze in zwei Reihen (hinten y 246, vorn y 270, abwechselnd, 32 px
  Abstand), der Platz folgt dem **Teamindex** des Projekts; ist er belegt
  (zweite Session desselben Projekts), kommt der nächste freie. Der Schreibtisch
  bleibt Station für `delegate`/`message`. Agents melden sich neben ihrem Lead.
- **Ruhende Figuren** verteilen sich deterministisch über freie Plätze:
  erst die vier Tischsitze, dann `REST` (17 Punkte über die ganze Breite). Jede
  Figur beginnt bei `hash(key) % 17` und nimmt den nächsten freien Punkt. Kein
  Stage-Zufall.
- **Namensschilder blenden aus:** `ActorView.tagAlpha` (0..1, fehlt = 1). Ohne
  Aktion (Arbeit, Gehen, Tragen, Jubeln, Denken, Meditieren, Blase) länger als
  8 s (÷ `pace`) blendet das Schild in 0,6 s aus und kehrt in 0,25 s zurück,
  sobald die Figur handelt, geht oder eine Blase hat. Leads blenden nie aus.
  Ein ausgeblendetes Schild nimmt im Layout keinen Platz ein.
- **Lead-Schilder überdecken sich nicht:** `layoutTags` lässt Lead-Schilder
  bis zu sechs Stufen steigen (`LEAD_TAG_LEVELS`), andere bis zu drei.
- **Roster:** `RosterEntry.short` (aus `ProjectInfo.short`, höchstens 12
  Zeichen, optional); der Streifen zeigt `short ?? label`.

## Regel 31: Der Ticker ist nie leer

- Ruhige Phase: Gab es 20 s (÷ `pace`) keine echte Zeile, steht oben eine
  feste Tipp-Zeile, darunter die letzten echten Zeilen (höchstens 3 zusammen).
  Ist der Ticker ganz leer, steht sofort eine Tipp-Zeile da. Eine neue echte
  Zeile verdrängt den Tipp. "All quiet in the hall." bleibt nur als
  Rückfall des Painters; die Stage liefert nie einen leeren Ticker (außer
  Regel 29: dort genau die Pausenzeile).
- Rotation alle 20 s, im Wechsel: **Chat-Befehl** ("Chat tip: try !help" ...
  `!about !project !pr !commit !cheer !attack !feedback`), **Commit-Witz**
  (`COMMIT_JOKES_SHORT`), **Zahl des Tages** aus den Zählern der Stage
  ("Number of the day: 12 deeds done" / commits / PRs, die erste mit Wert über
  0, sonst "The guild awaits its first deed").
- Feste englische Texte in `strings.ts` (`strings.tips`), kein Text aus der
  Session. Keine Zufallszahlen: Witz über `hash(seed, Nummer)`, daher
  reproduzierbar.

## Regel 32: Tore auf, Tore zu, Chronik des Tages

- **Tore öffnen:** Der erste Snapshot nach Start und der erste nach einer Pause
  (`gate.paused`, `paused`/`offline`-Link, dann `gate.resumed` oder Verbindung
  zurück) öffnet die Türen: `EffectView "doors"` (2,5 s, Türflügel und Lichtfall
  am linken Bogen), Ticker "The doors swing open", und alle Figuren des
  Snapshots gehen nacheinander (0,45 s Abstand, höchstens 3 s) von der Tür zu
  ihrem Platz, bis dahin unsichtbar. Das ändert Regel 1 für diesen einen
  Snapshot; jeder weitere Snapshot im Livebetrieb stellt wie bisher sofort hin.
  Ohne Ton.
- **Tore schließen (`gate.paused` mit Grund `"closing"`, vom CLI `ccstream
  closing`):** Ausnahme von Regel 29: Die Figuren verschwinden nicht sofort.
  Sie gehen nacheinander durch die Tür hinaus (Aufruf von links nach rechts,
  Abstand höchstens 1 s, zusammen etwa 5 s), Ticker genau eine Zeile "The guild
  closes its doors for today", `HudView.status` ist "paused", Ereignisse
  werden wie bei jeder Pause ignoriert. Erst wenn die letzte Figur weg ist,
  gilt `HallView.pause === "closing"`: Die Kerzen werden gelöscht, `HallView.dim`
  steigt in 3 s von 0 auf 1 (Nacht mindestens 0,3 + 0,5 · dim, Kerzenflammen ab
  dim 0,6 aus), am Brett hängt "Closed for today" / "See you tomorrow" statt
  "Short break", und eine Karte `kind: "chronicle"` (Überschrift "Chronicle of
  the day") bleibt die ganze Pause: drei Plaketten **PRs merged**, **Deeds**,
  **Commits** aus den Zählern der Stage; `CardView.lines` mit "Busiest hall:
  <Label>" (meiste Taten) und "Hero of the day: <Gildenname>" (meiste Taten
  einer Figur, Leads nur wenn sonst niemand). Ohne Taten, Commits und PRs keine
  Karte. Der Zustand endet mit `gate.resumed`, einem Snapshot ohne Pause oder
  einem `gate.paused` mit anderem Grund. Ein Snapshot mit `paused: true` hat
  keinen Grund und behält ihn; ein Link-Wechsel auf "paused" räumt die Halle
  dann nicht, "offline" schon. "break" und "away" (offline) bleiben wie in
  Regel 29, ohne Chronik.
- **Ton der Tore:** `doors` klingt als leises, tiefes "poof" (Tonhöhe 0,65,
  Gain 0,5), nach `cues.ts`; die Lead-Schilder nutzen `short ?? label`
  (Regel 30).
- Vorschau: `hall.html?case=crowd-order|ticker-idle|doors-open|closing-walkout|chronicle`.

## Regel 33: Bosskampf gegen den Bug-Dämon

- **Auftritt:** Jedes rote `ci.finished` schickt einen Bug-Dämon durch die Tür
  der Halle des Projekts (höchstens einer je Projekt; ein zweites Rot ändert
  nichts). Er geht in etwa 3,5 s zu seinem Platz (`BOSS_SPOTS`, `layout.ts`:
  zuerst frei vor dem Trainingshof, die weiteren nach links). Ein originelles
  Pixelmonster (Käferpanzer, Hörner, drei Augen, Zangen), etwa doppelt so groß
  wie eine Figur; in der gemeinsamen Halle (Regel 26) trägt der Panzer die
  Teamfarbe. `FrameView.bosses?: BossView[]` (`hp` 0..1, `state`
  `arrive|fight|die`); er steht in der y-Sortierung der Figuren. Über ihm ein
  HP-Balken mit dem Kurznamen des Projekts (`short ?? label`, höchstens 14
  Zeichen) auf der Textebene.
- **Treffer der Agents:** Jedes `tool.started` des Projekts: der Agent dreht
  sich zum Dämon, ein Schwung und ein Funke fliegen 0,2 s, dann Trefferblitz
  und "-N" (1 bis 4). Mindestens alle 0,4 s ein Effekt; dazwischen zählt der
  Schaden still. Agents allein senken die HP nie unter 10 %.
- **`viewer.attacked`:** Ein Zauberblitz fliegt in 0,5 s vom Fenster (Eule)
  oder vom rechten Rand zum Dämon, großer Blitz, goldenes "-N" (7 bis 13), der
  Dämon wackelt 0,4 s und blitzt weiß; Ton `smash`. Ziel ist der Dämon mit den
  wenigsten HP; ohne Dämon die Übungspuppe bei "Training" (Blitz und kleines
  Poof, kein Schaden). Zuschauer können ihn bis auf 2 % drücken, töten nicht.
  Mindestens 0,35 s Abstand, höchstens 8 Schläge zugleich in der Luft. Der
  Schaden wird erst bei der Landung abgezogen.
- **Tod:** Das nächste grüne `ci.finished` des Projekts: Todesanimation 1,6 s
  (Blitzen, Zerfall, Rauch), alle Figuren des Projekts jubeln (Regel 20), die
  Fanfare des grünen CI spielt, Karte `kind: "loot"` (Überschrift "Bug demon
  slain", in der gemeinsamen Halle Projektname als Zeile, Plakette "+N gold"
  mit 10 bis 99), danach Kamera (Regel 34).
- **Ton:** Effekt `attack` (`EffectView`, `ATTACK_FLIGHT`), Töne `hit` (leise)
  und `smash` (kurz). Der Alarm des roten CI läutet wie bisher beim Auftritt.
- **Reload:** `StageMemory.bosses?: {project, hp}[]` (optional, Version 1
  bleibt). Nach dem Snapshot stehen die Dämonen mit ihrer HP wieder da (ohne
  Auftritt, ohne Kamera). Bei Pause (Regel 16/29) sind sie unsichtbar und
  eingefroren, nicht gelöscht.
- Kein freier Text: nur das Label aus der Konfiguration und Zahlen.
- Vorschau: `hall.html?case=boss-arrive|boss-fight|boss-slain`.

## Regel 34: Kameraführung

- **Auslöser:** Merge-Karte (Ziel: Truhe am Tor), Dämon tritt auf (folgt ihm),
  Dämon stirbt, Rangaufstieg (folgt der Figur). Die Kamera fährt in 0,8 s
  (Smoothstep) bis 1,5-fach heran, bleibt 3 s und fährt in 0,8 s zurück.
  Höchstens 2 Fahrten je 30 s (÷ `pace`), nie zwei zugleich (weitere
  Anfragen verfallen), nie bei Pause oder Schließen (eine laufende endet).
- **Vertrag:** `FrameView.camera?: {x, y, zoom}` (Mitte des sichtbaren
  Ausschnitts, schon in die Halle geklemmt; fehlt = Gesamtansicht), von der
  Stage deterministisch aus Zeit und Ereignissen bestimmt.
- **Pixelsauber:** `camera.ts` rendert die Welt mit ganzzahlig vielen
  Gerätepixeln je Logikpixel (`floor(1,5 × Scale)`, bei Scale 2 also 3) und
  schneidet aus; im Halt ist das Verhältnis 1:1. Unterwegs wird mit nächstem
  Nachbarn abgetastet (kurz leicht ungleiche Pixel). Scale 1 zoomt nie. Texte
  der Welt (Namen, Blasen, Balken, Zahlen) folgen der Kamera; HUD, Ticker,
  Karte und Vorhang nie.

## Regel 35: Ränge

- Rang nach `tool.started` je Agent: Novice 0, Journeyman 25, Adept 75,
  Veteran 200, Master 500 (`RANK_DEEDS`, `rankFor`). Der Lead erhält keinen
  Rang. `ActorView.rank?: 1..4` (fehlt = Novice).
- **Aufstieg:** kurzer goldener Ausbruch (`EffectView "rankup"`, 1,4 s), Blase
  "Rank up: <Rang>" (feste Zeichenketten, `strings.ranks`, 3 s), Ton wie `ok`
  (höher), Kamera (Regel 34).
- **Abzeichen:** kleine Platte auf dem Hut (Bronze, Stahl, Gold; Master mit
  Glanz) mit einem bis drei Punkten, in `figures.ts`.
- **Reload:** `StageMemory.deeds?: [Schlüssel, Anzahl][]` (höchstens 60
  Einträge, die größten); ohne neuen Aufstieg.
- Vorschau: `hall.html?case=rank-up|camera-zoom`.

## Regel 33 bis 35: Feinschliff (Runde 2)

- **Der Dämon ist der Star:** Sprite in 2-facher Pixelgröße (`BOSS_SCALE`, etwa
  3 × Figurenhöhe, ohne Weichzeichnen), erster Platz vorn in der Mitte
  (`BOSS_SPOTS[0]` = 320, 306; weitere verteilt, alle auf der Bodenlinie). Er
  steht in der y-Sortierung vor den Figuren. Ruhende Figuren im Umkreis von
  `BOSS_CLEAR` (56 px) vor seinem Platz (REST-Punkte mit y > 268) werden nicht
  mehr belegt, schon dort stehende gehen zum nächsten freien Punkt.
- **HP-Balken:** 80 px breit, hoch über dem Kopf, darüber der Kurzname, im
  Balken die Zahl "N/100". Blitz, "-N" und der Text "!attack" liegen tiefer und
  verdecken ihn nicht. Leerlauf: Atmen (Panzer schwillt, Körper hebt sich) und
  Blinzeln der Augen alle 3,4 s.
- **Ticker:** Rotes CI: "Bug demon in <Kurzname>'s hall! !attack to help"
  statt "CI failed"; Tod: "Bug demon slain in <Kurzname>'s hall" statt "CI
  passed" (ohne Dämon bleibt "CI passed"). Feste Texte plus Label aus der
  Konfiguration. Kein Emoji im Canvas (weder Box-Browser noch Pixelschrift haben eine
  Emoji-Schrift): stattdessen ein kleines Pixelsymbol im Platz der Tonmarke
  (`TickerLine.icon`: "demon" Dämonenkopf, "swords" gekreuzte Schwerter). Die
  Chat-Zeilen des Herolds behalten ihre Emoji.
- **Kamera:** Höchstens eine weitere Fahrt wartet (statt zu verfallen; die mit
  höherer Priorität gewinnt). Priorität: Tod 3, Auftritt 2, Merge und Rang 1.
  Ein Tod schneidet sofort ein (weich, von der aktuellen Einstellung aus),
  verwirft das Wartende und zählt nicht gegen das Limit von 2 je 30 s.
- **Zuschauerblitz:** Funken bleiben auf dem Flugweg hängen und verlöschen; beim
  Einschlag steht kurz der feste Text "!attack" über dem Ziel (ohne Namen).

## Regel 33, Streifzüge des Dämons (Runde 3)

- Der Dämon steht nicht still: Er wandert langsam zwischen freien Bodenpunkten
  der vorderen Hälfte (`BOSS_ROAM`, `BOSS_BOUNDS`: x 70 bis 570, y 286 bis 306),
  Heimat und Auftrittsort bleibt `BOSS_SPOTS[0]` (vorn Mitte). Je Sprung 2 bis 3 s
  (Stage-Zufall `fx`, deterministisch), danach 1,2 bis 3 s Pause, halb Brüllen
  (0,9 s, Maul weit, Klauen hoch), sonst Atmen und Blinzeln; beim Auftritt
  brüllt er einmal. Er blickt in Laufrichtung. Watschelgang: der Körper senkt
  sich mit jedem Schritt (Stampfen), Beine wechseln (`BossView.walking`,
  `roaring`).
- **Stampfen und Schrecken:** Alle 7 bis 12 s ein Staubpuff; bis zu 4 Figuren
  im Umkreis (90 × 70 px) hüpfen kurz weg und zurück (0,5 s, `ActorView`
  x/y-Versatz) mit der festen Blase "!". Platz freihalten (Regel 33): ruhende
  Figuren meiden aktuelle Stelle und Sprungziel (`BOSS_CLEAR`). Umgestoßene
  Dinge gibt es nicht; das Stampfen reicht.
- **Treffer:** Er taumelt zurück (4 px, Zuschauerblitz 9 px, weich in 0,25 s);
  Blitz, Aufprallblitz und "-N" folgen dem laufenden Dämon (Zielpunkt wird
  jeden Schritt nachgeführt). Kamera beim Auftritt folgt ihm (Regel 34).
  HP-Balken und Name wandern mit.

- **Boden und HUD:** Füße und Schatten des Dämons bleiben mindestens 8 px über
  dem Rahmen des Tickers (`BOSS_BOUNDS.y1` = 302, HUD ab 314); eine
  Verkleinerung war nicht nötig.

## Regel 33, drei Gestalten für den Dämon (Runde 4)

- `BossVariant`: **imp** (Fehlerteufel: gebückt, zwei gebogene Hörner,
  Fledermausflügelstummel, Spitzschwanz, breites Grinsen mit Zähnen, zerrissene
  Schriftrolle, Teamfarbe als Rune auf der Brust), **bug** (breiter Käfer, klarer
  Kopf, große Kiefer, sechs gegliederte Beine, gespaltener Panzer mit
  leuchtendem Riss in Teamfarbe, Fühler; Standard), **golem** (Stein und Schleim
  aus kaputtem Code, ein großes zorniges Auge, flackernde Glitch-Blöcke, Teamfarbe
  als Glühen). Alle: 1-Pixel-Umriss in Tinte, höchstens 8 Farben, Licht von
  links oben, etwa 2,5 × Figurenhöhe (Raster 2-fach), Posen Stehen
  (Atmen, Blinzeln), Gehen (Watscheln, Stampfen), Brüllen, Taumeln, Tod.
- Auswahl: `BossView.variant?`; fehlt es, gilt der Standard des Painters
  (`setDefaultBossVariant`, in `main.ts` über `?boss=imp|bug|golem`, sonst
  `bug`), bis Kevin wählt. Verhalten (Wandern, Treffer, Kamera) bleibt gleich;
  Trefferpunkt `BOSS_HIT_DY` 30, Balken 94 px über den Füßen.
- Vorschau: `hall.html?case=boss-variants[&pose=walk|roar|hit]`.

- **Kevins Wahl: der Imp** ist Standard (Stage, Seite ohne `?boss`, Vorschauen);
  `bug` und `golem` bleiben über `?boss=` wählbar. Die Rune auf der Brust ist
  jetzt eine Raute mit Punkt in Teamfarbe (kein Buchstabe).

## Regel 36: Tavernenmusik

Ein leises, erzeugtes Musikbett unter den Geräuschen (Regel 27 bis 29, 32, 33).
Alles wird mit WebAudio gebaut, keine Datei, keine bekannte Melodie.

- **Stimmen:** Laute (Karplus-Strong-Saite, als Puffer je Tonhöhe), Bass (tiefe
  Saite), weiche Blockflöte (Obertöne, Vibrato nach dem Ansatz, Atemrauschen),
  Rahmentrommel (Schlag und Rand) und Tamburin (zwei kurze Rauschstöße).
  Dateien: `web/src/audio/tune.ts` (Noten, rein), `conductor.ts` (Zustand und
  Ducking, rein), `music.ts` (Klang und Planung), Einbau in `index.ts`.
- **Noten:** Phrasen zu 8 Takten im 4/4, D-dorisch oder G-mixolydisch, 80 bis
  100 BPM. Jede Phrase wird aus dem Seed frisch gewürfelt (Akkordfolge, zwei
  Arpeggien der Laute, zwei Flötenrhythmen, Trommelmuster, Tamburin ja/nein);
  keine gleich der vorigen, in 10 Minuten (rund 30 Phrasen) wiederholt sich keine.
  Geplant wird taktweise rund 1,6 s voraus; ein Wechsel der Spielart greift
  deshalb am nächsten Taktstrich.
- **Spielarten** (`conductor.ts`, nur aus `FrameView`):
  - `normal`: im Leerlauf (`hall.idle`) Pegel 0,75.
  - `break` (`hall.pause === "break"`, auch der Gang nach draußen vor "closing"
    und jede andere Pause): halbe Dichte (Laute nur auf den Schlägen, Flöte nur
    auf 1 und 3, ein Trommelschlag je Takt, kein Tamburin), gleiche Melodie.
  - `closing` (`hall.pause === "closing"`, also nach dem Hinausgehen, Regel 32):
    die Musik blendet in 8 s aus, danach Stille.
  - `away` (`hall.pause === "away"` oder `hud.status === "offline"`): Stille
    (0,6 s Abblendung).
  - Boss (`bosses` mit `state` ungleich `die`, Regel 33): eigener Strom in
    D-phrygisch (düster), 104 bis 116 BPM, Trommel auf Achteln mit Tamburin.
    Danach spielt der normale Strom dort weiter, wo er stehen blieb. Beim
    ersten Bild mit `state: "die"` erklingt einmal ein kurzer Siegesakkord
    (D-Dur, Laute, Flöte, Trommel), am Ducking vorbei.
  - Eine Pause schlägt den Boss. Beginn und jeder Wiedereinsatz nach Stille:
    4 s Einblenden.
- **Ducking:** Ereignisklänge (alles außer den Arbeitsklängen) drücken die
  Musik über einen eigenen Verstärker auf 0,5 (−6 dB) in 15 ms, halten 1 s und
  geben in etwa 0,5 s frei. Arbeitsklänge drücken nur auf 0,8 (−2 dB) und nie
  einen laufenden Ereignis-Duck kürzer (`duckOps`, `DUCK`). Ein zweiter Klang
  im Halten verlängert es.
- **Siegesakkord:** Im Bild, in dem der Dämon zu sterben beginnt, wird die
  Fanfare des grünen CI (derselbe Schritt der Stage) unterdrückt; der Akkord
  ersetzt sie. Mit `music=0` bleibt die Fanfare.
- **Pegel:** `MIX.music` 0,0193. Musikbett allein (60 s, mit dem Einblenden)
  −34,0 LUFS (ab 10 s −33,9), Spitze −17 dBFS; `break` −37,2, Boss −32,5.
  Gesamtmischung Demo 60 s (Seed 1 ab 140 s) −22,4 LUFS, ohne Musik −22,6;
  Seed 3 ab 330 s −22,2.
- **Parameter:** `music=0` aus, `music=0.5` skaliert, Standard 1.
- **Vorschau:** `sound.html` hat Abspielen/Stopp, `break`, `boss` und
  "victory sting"; `?render=music&variant=normal|break|boss`.
- Tests: `tests/web/music.test.ts`.

## Regel 37: Das Ritual (CI als Cliffhanger)

Anlass: Jeder Push soll spannend sein, solange die CI läuft: Ausgang offen, Grün oder Rot löst auf.

- **Ereignisse (Vertrag):** `ci.started {project, total?, branch?, pr?}` (der Poller sieht
  einen neuen Workflow-Lauf nach der Baseline; nie beim ersten Poll), `ci.progress {project,
  done, total}` (Jobs eines laufenden Laufs, nur wenn sich `done` ändert; nur abgefragt, wenn sich
  die Lauf-Liste geändert hat) und `bet.tally {project, green, red}` (Zahl der Wettenden je
  Seite, nie Namen; vom Chat bei jeder Wette). Alle gehen wie jedes Ereignis durchs Gate
  (Bildschirmzeit).
- **Kreis:** In der Hallenmitte, auf dem blauen Kaminteppich (350/271, Ring 46 mal 15 px), leuchtet
  ein goldener Ring auf, mit einem Funken, der umläuft. Die ferne Hälfte liegt hinter den Figuren,
  die nahe davor: nichts verdeckt den Ring. Die Katze schläft am Rand des Teppichs (`catNap`). Eine Rune je Job (`total`, höchstens 12;
  unbekannt: sechs, eine pulsiert), hell, wenn der Job fertig ist (`done` von `total`). Der Lead
  des Projekts geht in die Kreismitte und meditiert (Errand-Leg, 30 s). Eine Sanduhr rechts davon
  zeigt die vergangene Zeit (240 s bis leer).
- **Freihalten:** Waage und Sanduhr stehen im vorderen Streifen des Bodens (Waage links vor dem Kreis, Sanduhr
  rechts), unter den Plätzen der Gildenmeister, auf einem weichen dunklen Fleck, damit sie sich gegen alles
  dahinter abheben. Solange ein Ritual läuft, ruht dort niemand: Ruhepunkte in diesen Zonen (`RITUAL_ZONES`)
  und im Kreis sind gesperrt, wer dort ruhte, weicht beim Start auf den nächsten freien Punkt aus.
- **Waage:** Links vor dem Kreis (etwa 1,5 mal so groß wie zuerst) stehen zwei Schalen mit Münzstapeln (grün links, rot rechts, bis
  zu fünf Münzen) und kleinen Ziffern (die Zahlen aus `bet.tally`); der Balken neigt sich zur
  schwereren Seite. Wetten, die vor `ci.started` eintreffen, zählen mit.
- **Paarung nach Lauf:** `ci.started`, `ci.progress`, `ci.finished` und `ci.cancelled` tragen optional `run`
  (die GitHub-Run-Id; der Poller setzt sie immer). Der Stage paart nach `<Projekt>#<run>`: das Ergebnis eines
  Laufs beendet nur seinen eigenen Kreis (ein grünes main beendet nicht den Kreis eines Branches), und
  `ci.progress` eines anderen Workflows bewegt die Runen nicht. Ereignisse ohne `run` paaren wie früher
  nach Projekt. Der Dämon der Regel 33 und die Serie der Regel 42 bleiben Sache des Projekts.
- **Mehrere Läufe:** Ein Kreis zeigt den Lauf, der zuerst gestartet ist; andere warten als kleine Runenmarken
  (höchstens fünf) unter dem Kreis. Das Ergebnis eines wartenden Laufs löst nur still auf; endet der erste,
  übernimmt der nächste.
- **Grün:** Lichtsäule (steigt in 0,35 s, hält, dünnt aus), goldener Schein, aufsteigende
  Funken, der Kreis verblasst (2,4 s, `WIN_SECONDS`); dazu wie bisher Jubel und Fanfare, bei
  einem Dämon Regel 33.
- **Rot:** Der Kreis reißt (Risse wachsen in 0,8 s, roter Schein), nach 0,85 s springt der Dämon
  (Regel 33) aus dem Kreis auf seinen Platz (Sprung 0,7 s, 30 px hoch, Kamera auf den Kreis),
  der Kreis ist nach 1,5 s weg (`LOSE_SECONDS`). Ohne Ritual kommt der Dämon wie bisher durch die
  Tür.
- **Abbruch:** `ci.cancelled {project}` (ein angekündigter Lauf endet abgebrochen oder übersprungen):
  der Kreis erlischt in 1,2 s (graue Wölkchen), kein Dämon, kein Jubel, keine Tickerzeile. Wetten
  bleiben unausgezahlt und verfallen wie bisher.
- **Jobs:** Der Poller fragt die Jobs angekündigter, unfertiger Läufe in jedem Zyklus (höchstens
  die neuesten 3 je Projekt), auch wenn die Lauf-Liste unverändert ist (304).
- **Ticker:** feste Vorlage `Ritual begins · <Label>`; sonst nur die Zeilen der Regeln 20/33.
- **Musik (Regel 36):** `MusicDirective.tension` 0..1, solange ein Ritual läuft: 0,3 plus
  0,7 mal (fertige Jobs / alle Jobs), ohne Jobzahl langsam mit der Zeit bis 0,5. Ein Herzschlag
  (Doppelschlag, Abstand 1,15 s sinkt auf 0,55 s, Gewicht steigt) liegt unter dem Bett und wird
  mit ihm geduckt. Weg mit dem Ergebnis.
- **Ausfälle:** Ein Lauf ohne Ergebnis (abgebrochen) fällt nach 30 Minuten weg. Bei Pause ist das
  Ritual unsichtbar, bei Offline/Neustart weg.
- **Regie (Rundgang):** `ci.started` zählt 5 für den Hallenwechsel.
- **Demo:** Jeder Demo-Push durchläuft das Ritual (`ci.started`, drei `ci.progress`, fünf
  `bet.tally`, dann das Ergebnis); `?source=demo&seed=16&project=demo&at=212` zeigt es laufend,
  `at=475.2` Grün, `at=226.4` Rot mit Dämon.

## Regel 33, Der Dämon wächst (Runde 5)

Je länger die CI eines Projekts rot bleibt, desto stärker der Dämon. Reine Ableitung im Stage aus der
Bildschirmzeit seit dem roten `ci.finished`, kein neuer Vertrag, deterministisch.

- **30 min:** 1,25-fache Größe (`BossView.grow`) und eine dunkelrote Aura (`aura`); Ticker "The demon grows
  stronger · <Label>".
- **60 min:** Er löscht Kerzen (`HallView.gloom.candles`): alle 45 s eine weitere, die nächste zu ihm
  zuerst (zwei Wandleuchter, Schreibtisch, Tisch, Bodenkerze; Flamme und Licht fallen weg); Ticker "The
  demon steals the candles · <Label>".
- **180 min:** Das Feuer im Kamin schrumpft in 20 min zu Glut (`gloom.hearth`, Flamme und Licht kleiner,
  ein paar atmende Kohlen), die Halle wird leicht dunkler (`gloom.dim` bis 0,3 auf alle Lichter); Ticker
  "The hearth is dying · <Label>".
- **Grün:** Alles ist sofort zurück; war der Dämon mindestens auf Stufe 2, läuft eine warme Lichtwelle
  über die Halle (`HallView.relight` 0..1 in 1,6 s).
- Mehrere Dämonen: der älteste bestimmt die Stimmung. Bei Pause unsichtbar. Das Alter überlebt einen
  Reload (`StageMemory.bosses[].age`, optional, Sekunden).
- Vorschau: `hall.html?case=demon-30|demon-60|demon-180`.

## Regel 38: Der Tagesraid

Ein Ziel pro Tag und Stream: `goal_merges` zusammengeführte PRs seit `starts` (lokale Uhrzeit).

- **Konfiguration:** `raid: {enabled (false), goal_merges (5), starts ("08:00"), label ("Daily raid")}`;
  der Text der Leiste kommt aus `label`.
- **Zählung im Kern** (`src/raid/raid.ts`, Senke hinter dem Gate): zählt `pr.merged` des laufenden
  Fensters, setzt zu `starts` zurück, schreibt `<state_dir>/raid.json` (0600). Reload und Warmstart
  behalten die Zahl. Das Snapshot trägt `raid {done, goal, label}` (optional); zum Fensterwechsel geht
  ein frisches Snapshot an alle Clients.
- **Leiste:** Pergamentleiste unter dem Zielkasten oben links, "<label> 2/5 merges" in größerer Schrift (16 px
  Pixelschrift, dunkle Tinte mit hellem Rand) mit kräftigem Fortschrittsbalken (voll: Gold, ein Glanzpunkt läuft;
  fertig: goldener Rahmen, leuchtende Platte und ein grünes Häkchen-Siegel rechts). Der Director (über allen Hallen) hält die Zahl:
  Snapshot setzt sie, jedes `pr.merged` danach zählt eins.
- **Ziel erreicht** (nur beim Übergang durch ein Ereignis, nicht bei einem schon vollen Snapshot): Karte
  "Daily raid complete / 5 of 5 merges" (7 s), eine Fanfare; im Chat einmal "🏰 Daily raid complete!".
- **Abschluss (Regel 32):** Die Chronik-Karte nennt "Daily raid: complete" oder "Daily raid: 2 of 5"; die
  Chat-Zeile der Chronik hängt "Daily raid: complete!" oder "Daily raid: 2/5, not reached." an.
- **Demo:** Ziel 3; `?source=demo&seed=16&at=100` zeigt 0/3, `at=185` die Karte (der dritte Merge fällt auf 183 s, seit Regel 42 mit dem legendären Fund bei 120 s).

## Regel 39: Der Herold

Bei großen Momenten spricht ein Herold einen festen englischen Satz (Stimme "Bill" von ElevenLabs).
Keine freien Texte, keine Namen, keine Dateinamen: gesprochen wird nur, was in `web/src/audio/lines.ts`
steht, je Anlass zwei kurze Varianten (höchstens acht Wörter, Fantasy-Ton).

- **Anlässe** (aus dem FrameView, im Vergleich zum Bild davor; das erste Bild ist nur Basis):
  `ritual.start` (der Kreis erscheint), `ritual.green` (Gewinn), `ritual.broken` (Kreis bricht),
  `demon.slain` (ein Dämon stirbt), `pr.merged` (Karte "Quest complete"), `raid.complete` (Karte
  "Daily raid complete"), `doors.close` (Pause `closing`) und `doors.open` (Wiederaufnahme nach einer
  Pause; ein bloßer Reconnect aus "offline" zählt nicht).
- **Abstand und Vorrang:** höchstens eine Ansage zugleich, mindestens 20 s Abstand (`MIN_GAP`); was in
  den Abstand fällt, entfällt, es wird nichts nachgeholt. `ritual.broken` und `demon.slain` setzen sich
  immer durch: ohne Abstand, und sie schneiden eine laufende Ansage kurz ab. Mehrere Anlässe im selben
  Bild: der erste der Reihenfolge broken, slain, raid, green, merged, start, close, open.
- **Variante:** je Anlass abwechselnd, der Start aus Seed und Anlass; gleicher Seed, gleiche Folge.
- **Ducken (wie Regel 36):** Musik und Geräusche gehen für die ganze Ansage zurück (auf 0,4, schneller
  Abstieg, gehalten für Länge plus 0,25 s, dann in 0,5 s zurück; `voiceDuckOps` im Conductor, rein).
- **Dateien:** `web/public/voice/<id>-<n>.mp3`, einmal erzeugt mit `scripts/voice-render.ts` (liest
  `ELEVENLABS_API_KEY` aus `.env.voice`, nie ausgegeben; vorhandene Dateien werden übersprungen, um
  Zeichen des Gratis-Tiers zu sparen). Der Renderer lädt sie im Hintergrund; fehlt eine, ist es still.
- **Schalter:** `voice=0` in der URL schaltet die Ansagen ab, alles andere klingt wie zuvor.
- **Pflicht (Gratis-Tier):** `!about` nennt "Voice: ElevenLabs".

## Regel 40: Das Questbrett

Ein Brett an der Wand (links neben dem Banner, `QUEST_BOARD`) zeigt bis zu 4 offene PRs.

- **Quelle:** der Poller, nur für Projekte mit `repo`, das laut GitHub öffentlich ist. Private Repos und
  Projekte ohne Repo liefern nichts (also auch kein Titel). Der Titel stammt aus der GitHub-API, wird auf
  28 Zeichen gekürzt (`…`) und läuft vor dem Senden durch denselben Scanner wie jeder GitHub-Text
  (Treffer: Quest weg, Gate pausiert).
- **Vertrag:** `Snapshot.quests?: {project, number, title, commits, ci}[]` (höchstens 4, optional, ein alter
  Stand bricht nicht) und das Ereignis `quest.commits {project, number, commits}`, wenn sich die
  Commit-Zahl eines offenen PRs ändert (Detail nur beim Wechsel von `updated_at` abgefragt, höchstens
  4 Abfragen je Zyklus, nie beim ersten Poll). `ci` ist das Ergebnis des neuesten Laufs des PRs.
- **Zettel:** je Quest ein Pergamentzettel: Siegel links (grün, rot, bernstein pulsierend während die CI
  läuft, graues Ringlein unbekannt), der Titel (Textebene), rechts Kerben, eine je Commit bis 8.
- **Laufend** hält der Stage das Brett aus den Ereignissen aktuell: `pr.opened` legt vorne einen neuen
  Zettel an (Titel aus dem Ereignis, gekürzt; der älteste fällt bei mehr als vier ab), `quest.commits`
  setzt die Kerben, `ci.started`/`ci.finished` mit `pr` setzen das Siegel (ohne `pr` ändert sich nichts).
  Jedes Snapshot setzt die ganze Liste neu.
- **Merge:** `pr.merged` streicht den Zettel ab: goldener Strich, grüner Haken, nach 0,5 s sackt er ab und
  verblasst, nach 1,8 s ist er weg (`QUEST_STRIKE_SECONDS`).
- **Geschlossen ohne Merge:** `pr.closed {project, number}` (Poller, nur für PRs, die offen gesehen wurden,
  nie beim ersten Poll; geht durchs Gate und in den Verlauf): der Zettel sackt leise ab und verblasst in
  1,8 s, ohne Gold, Haken, Jubel oder Tickerzeile.
- **Lesbarkeit:** runde Siegel (7 px, dunkler Rand, Glanzpunkt, kräftige Farben), "läuft" pulsiert; das
  Brett wird nach der Hallenbeleuchtung gemalt, damit nichts abgedunkelt wird; Titel in dunklerer Tinte.
- Im gemeinsamen Saal alle Projekte, im Einzelsaal nur die des Projekts. Bei Pause unsichtbar. Ein ohne
  Merge geschlossener PR bleibt bis zum nächsten Snapshot (Reload, Fensterwechsel) stehen.

## Regel 41: Die Zuschauer-Lehrlinge

Wer in den letzten 10 Minuten in den Chat geschrieben hat, steht als kleiner Lehrling am vorderen Rand
der Halle (`APPRENTICE_AT`, links nach rechts), höchstens 8.

- **Kern** (`src/chat/apprentices.ts`, nur im Speicher): jede Chatnachricht (auch ohne Befehl) hält den
  Zuschauer 10 Minuten gegenwärtig. Er bekommt den niedrigsten freien Platz 0..7 und behält ihn, solange
  er da ist; sind alle acht belegt, wartet der Neue ohne Platz. Farbe: die Twitch-Namensfarbe
  (`payload.event.color`), sonst eine aus einer festen Palette von acht, gewählt nach der Nutzer-Id (für
  den Lauf stabil). Broadcaster und Bot-Konto bekommen keinen.
- **Vertrag, ohne Namen, Texte, Ids und Hashes:** `viewers.present {apprentices: {slot, color}[]}` (immer
  die ganze Liste, bei jeder Änderung; direkt, nicht durchs Gate, damit Plätze und Gesten zusammenpassen),
  dasselbe Feld `Snapshot.apprentices?`, `viewer.attacked` mit optionalem `slot`, und `viewer.bet {slot,
  side}`. Wer keinen Platz hat, löst keine Geste aus; `!attack` wirkt trotzdem wie bisher.
- **Figur:** etwa 60 % einer Figur, Spitzhut und Robe in der Farbe des Zuschauers, atmet; beim Auftritt
  ein Farbwölkchen (0,4 s).
- **`!attack`:** der Lehrling schlägt mit einem kleinen Schwert (0,55 s) und der Zauberblitz der Regel 33
  startet bei ihm statt am Fenster.
- **`!bet`:** er wirft eine Münze im Bogen zur Waage der Regel 37 (0,8 s).
- Bei Pause unsichtbar; mit Pause oder Reload kommt die Liste aus dem nächsten Snapshot.
- **Demo:** Brett mit drei Zetteln, Zuschauer kommen und gehen, Schläge und Wetten nach festem Plan:
  `?source=demo&seed=16&at=140` zeigt beides.

## Regel 42: Seltene Ereignisse

Drei Dinge, auf die man wartet, alle nur aus öffentlichen Projekten (die Quelle sind GitHub-Ereignisse des
Pollers), mit festen Texten.

- **Legendärer Fund:** Ein gemergter PR mit mehr als 1000 geänderten Zeilen (`additions + deletions` aus der
  PR-Detail-Abfrage des Pollers, `LEGENDARY_LINES`) bekommt statt der Truhe am Tor den Effekt `legendary`
  (7 s): mitten in der Halle springt eine große goldene Truhe auf (doppelte Größe, harte Pixel), Lichtstrahlen
  fächern nach oben, ein Münzregen fällt über die ganze Halle und bleibt liegen, Funken, Kamera auf die Mitte.
  Die Ergebniskarte der Regel 20 kommt erst nach 4,5 s, damit sie die Truhe nicht verdeckt; Jubel wie immer.
  Eigener Fanfaren-SFX `legendary` (längere Blechläufe, Akkord, Pauke, Münzklingeln; mindestens 10 s Abstand).
  Ticker "A legendary find · <Label>". Kein Vertrag: der Stage rechnet aus dem vorhandenen `pr.merged`.
  Herold (Regel 39): neuer Anlass `legendary` mit Vorrang, zwei Sätze ("A legendary treasure is found!").
- **Serie:** Fünf grüne `ci.finished` in Folge in einem Projekt, ohne Rot dazwischen (abgebrochene Läufe
  ändern nichts), hängen ein Ruhm-Banner (purpur-rot mit Gold, `STREAK_BANNER`, rechts neben der Glocke)
  für 20 s auf: Zahl der Läufe und Kurzname des Projekts (Textebene); Ticker "<N> green runs in a row ·
  <Label>". Weiter zählt jede fünfte. Der Zähler lebt im Renderer (seit dessen Start), kein Vertrag.
- **Nachtschicht:** `commit.pushed` trägt optional `night: true`, wenn es der erste Commit einer Nacht ist
  (Ortszeit des Hosts 23:00 bis 05:00, eine Nacht heißt nach dem Datum, an dem sie begann, höchstens einmal
  je Nacht über alle Projekte, nur im Speicher des Pollers). Der Effekt `nightshift` (8 s): eine Eule
  schwebt von links ein und landet auf dem Fensterbrett (blinzelt, bleibt bis zum Ende), der Mond geht
  größer auf, mit Schein; kein Ton. Ticker "Night shift · <Label>". Die Entscheidung fällt im Kern, weil
  der Renderer im Container eine andere Zeitzone haben kann.
- **Demo** (`seed=16`, feste Zeiten): legendärer Fund bei 120 s (`?...&at=124`), Serie bei 342 s
  (`&project=poe2&at=345`), Nachtschicht bei 380 s (`&project=demo&at=384`).

## Regel 43: Die Erklärkarte "What am I watching?"

Ein neuer Zuschauer soll in zehn Sekunden verstehen, was er sieht: echte KI-Agenten bauen gerade echte Software.

- **Karte:** eine Pergamentkarte im HUD (oben in der Mitte, x 205 bis 455, y 52; Pixelschrift 16 px, dunkle
  Tinte mit hellem Rand, Titel in Dunkelgold, je Zeile ein kleines Pixel-Icon). Sie liegt frei vom Questbrett
  (links), vom Raid-Balken, vom Ticker und von den Zählern. Feste englische Texte in `strings.explain`, kein freier
  Text. Sie gleitet kurz ein und blendet aus (0,5 s), `HudView.explain {variant, age, seconds}`.
- **Drei Varianten, die abwechseln** (0, 1, 2, 0, ...): (0) "What am I watching?": jede Figur ist ein echter
  KI-Coding-Agent / sie bauen gerade echte Software / Pushes werden zu Ritualen, `!bet green` oder `!bet red`;
  (1) "Where the work happens": Library = Code lesen, Forge = Code schreiben, Alchemy = Befehle ausführen,
  Training = Tests, Ravens = Web-Abfragen, Quests = Aufträge (so wie `STATION_FOR_TOOL` und die Schilder in
  `STATIONS` es festlegen); (2) "Join the guild": `!cheer`, `!attack`, `!bet green` oder `!bet red`.
- **Takt:** 12 s sichtbar (`EXPLAIN_SECONDS`), danach frühestens nach 4 Minuten seit dem Beginn der letzten
  (`EXPLAIN_EVERY` = 240 s). Sofort, nämlich 3 s nach dem ersten Live-Snapshot einer Seite, und 8 s nach jedem
  `gate.resumed` (Streamstart nach einer Pause, nach den Toren); ein bloßer Reconnect oder Deploy löst sie nicht aus.
- **Ruhe:** nie während eines Rituals oder seines Ausgangs, eines Dämons (Regel 33), der Truhe (Regel 42), einer
  Ergebniskarte oder einer Pause. Ist sie fällig, wartet sie, bis die Halle ruhig ist; beginnt währenddessen etwas
  davon, verschwindet sie sofort und kommt nach 20 s wieder in Frage.
- **Schalter:** `explain=0` in der URL (`DirectorOptions.explain` / `StageOptions.explain`); die Clips (`web/src/clip.ts`)
  geben `explain: false` und zeichnen ohnehin kein HUD.
