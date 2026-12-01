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
