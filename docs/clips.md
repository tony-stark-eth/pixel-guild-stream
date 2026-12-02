# Kurzclips (S5)

Hochkant-Clips (1080×1920, 30 fps, H.264/AAC) aus dem Ereignisverlauf, gerendert im echten
Renderer. Kein Abfilmen des Streams: der Verlauf wird Bild für Bild neu abgespielt, mit fester Uhr.

```
ccstream clip --list [YYYY-MM-DD]            # Rituale mit Ausgang, Dämonensiege, Tagesraid
ccstream clip --at 2026-12-02T07:26:00Z      # rendert nach recordings/clips/<Tag>_<Zeit>-<Art>-<Projekt>.mp4 (+ .png)
ccstream clip --at <ISO> --before 20 --after 40 --out /pfad/clip.mp4
```

## Ablauf

- **Plan** (`src/clip/plan.ts`, rein): liest `state/history/<Tag>.ndjson` über `parseHistoryLine`.
  Bildschirmzeit ist `shown` (seit PR #31); ältere Zeilen schätzen sie als `ts` plus Gate-Verzögerung
  (Snapshot `delay`, sonst 30 s) für Sitzungs- und GitHub-Ereignisse, `ts` für Snapshots und
  Zuschauer-Ereignisse. In Dateireihenfolge nie rückwärts. `--at` und `--list` sprechen in dieser Bildschirmzeit (UTC).
- **Kandidaten:** ein `ci.finished`, dessen Lauf gerade der Kreis war (wie die Stage: Läufe nach
  `project#run`, der zuerst gestartete ist der Kreis, während ein Ergebnis spielt, zeigt sich kein
  zweites; ohne `run` nach Projekt und nur bei gleichem Branch), ein grüner Lauf, der einen Dämon besiegt, und das `pr.merged`, das den
  Tagesraid voll macht. Liegt `--at` bis 15 s neben einem Kandidaten, wird er genommen.
- **Schnitt:** Ritual und Dämon: 3 s vor dem Start bis 7 s danach in Echtzeit, dann Zeitraffer
  (ganzzahlig, höchstens rund 6 s, Anzeige "▶▶ ×N"), dann 12 s vor bis 12 s nach dem Ausgang.
  Raid: 15 s davor, 10 s danach. Ohne Kandidat: 20 s davor, 40 s danach. Höchstens 90 s.
  Vorlauf ab dem letzten Snapshot vor dem Clip wird gerechnet, aber nicht gemalt; Snapshots im Clip
  selbst entfallen (sonst springt die Halle bei einem Reload).
- **Datenschutz:** nur Projekte der aktuellen Config (Snapshot-Projekte, Sitzungen und Quests
  werden gefiltert), Gegenstand eines Clips nur ein Projekt mit öffentlichem `repo`. Texte sind feste
  Zeilen (`web/src/clip/timeline.ts`) plus das Label aus der Config. Keine Zuschauernamen.
- **Seite** (`web/src/clip.ts`, Einstieg wie `web/tools/shot.sh` als `file://`-Bundle): oben Titelband
  (Projekt, fester Haken, z. B. "Will the spell hold?"), Mitte die Halle als Quadrat (Boden bis
  Oberkante des HUD, nächster Nachbar). Kamera im Ritual- und Dämon-Clip durchgehend auf dem
  Runenkreis (Ausschnitt 156 px, der Ring füllt rund 60 % der Breite, Waage und Sanduhr daneben),
  auch vor dem Start und im Zeitraffer; nur zum Ausgang (−0,1 bis +4,5 s) zieht sie auf 260 px auf,
  beim Dämonensieg folgt sie dort der Stage-Kamera (Regel 34). Raid und sonstige Momente: ganze
  Höhe (312 px), folgt der Stage-Kamera. Unten der Stand
  ("Trials 3 / 7") und nach dem Ausgang das Ergebnis. HUD und Ticker fehlen. Im Ritual-Clip nur
  CI-Karten (failed, loot), damit weder eine Merge-Karte noch ihr Herold den Moment stiehlt.
- **Ton:** zweiter, stiller Durchlauf in einem `OfflineAudioContext` (Betten, Ereignisse, Musik,
  Herold-mp3 aus `web/public/voice`, im Speicher übergeben). Im Zeitraffer Geräusche auf 0,3.
  Danach auf −14 LUFS: Verstärkung, Limiter bei 4-facher Überabtastung auf −3,1 dBFS (Reserve für
  AAC), bis zu fünf Korrekturläufe (`loudnorm` verfehlte das Ziel wegen der Fanfaren-Spitzen).
- **Treiber** (`src/clip/render.ts`, `chrome.ts`): `google-chrome --headless=new
  --remote-debugging-pipe` (kein Port), Bilder als PNG über die Pipe in `ffmpeg` (crf 18,
  AAC 160k). Build, Chrome und ffmpeg unter `nice -n 15`, Temporäres unter
  `~/.cache/claude-tmp/cc-session-visualize-stream/clip-*`. Nichts davon berührt die Box.

Probe 2026-12-02: Ritual News Aggregator (430 s, grün), 40 s, 22,4 MB, rund 75 s Rechenzeit,
−14,1 LUFS, True Peak −1,4 dBTP (gemessen am fertigen mp4).

## Offen

- Verlauf vor PR #31 hat kein `run`, die Stage paart dort nach Projekt. Der Plan lässt deshalb ein
  `ci.progress` ohne `run` nur durch, wenn seine Jobzahl die des Laufs im Kreis ist (`LegacyRuns`);
  sonst sprangen die Runen (Probe: 0/2 auf 6/8). Neue Läufe tragen `run`, die Stage paart sie selbst.
- Der Live-Renderer hat ein Gedächtnis (localStorage: Zähler, Ränge, lebende Dämonen); der Clip
  kennt nur Snapshot und Verlauf.
- Upload bleibt manuell.
