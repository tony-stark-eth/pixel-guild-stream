# Nächste Schritte

Stand: 2026-12-01. Phase M0 (Konzept, Review, zehn Looks). Noch kein Code, und
vor Kevins Look-Auswahl wird auch keiner geschrieben.

## Läuft gerade im Hintergrund

- Reviewer (Opus) schreibt `docs/review.md` (deutsch, Rangliste, max. 700 Wörter).
- Fünf Forks zeichnen je zwei animierte SVG-Mockups nach
  `docs/visual-proposals/mockups/`:
  `01-pixel-werkstatt`, `02-iso-miniaturstadt`, `03-abenteurergilde`,
  `04-raumschiff`, `05-ameisenbau`, `06-fabrik`, `07-ascii-dungeon`,
  `08-profikueche`, `09-spieltisch`, `10-solarpunk-garten`.

## Danach, in dieser Reihenfolge

1. Mockups prüfen: alle zehn Dateien vorhanden, gültiges XML, je ein kleiner
   Screenshot (`google-chrome --headless --disable-gpu --hide-scrollbars
   --screenshot=<scratchpad>/NN.png --window-size=960,540 file://…svg`).
   Grobe Fehler vom jeweiligen Fork nachbessern lassen (SendMessage).
2. `docs/visual-proposals/index.html`: den Platzhalter `<!--PICK-->` durch die
   Empfehlung ersetzen (zwei, drei Sätze plus `<ol>` mit Links `#look-NN`).
   Vorläufige Favoriten nach Konzept: 04 Raumschiff (lesbar, Drama, mittlerer
   Aufwand), 03 Gilde (Lead/Arbeiter als Geschichte), 10 Garten (Fortschritt
   bleibt), dazu 05/06 als die Looks, die viele Agents vertragen. Nach Sicht
   der Mockups endgültig festlegen. Texte und Vergleichstabelle an die
   tatsächlichen Bilder anpassen.
3. Review einarbeiten: berechtigte Punkte in `docs/konzept.md` ändern, am Ende
   von `docs/review.md` einen Abschnitt "Entscheidungen des Leads" anfügen
   (übernommen / abgelehnt mit Grund).
4. Seite als Artifact veröffentlichen: `file_path` = index.html, `files` =
   `{"mockups/NN-slug.svg": "docs/visual-proposals/mockups/NN-slug.svg", …}`,
   `icon: "tv"`, Beschreibung ein Satz. Quickstart wurde schon aufgerufen.
   Vorher höchstens ein Screenshot der lokalen Seite.
5. Committen und pushen (`main`, Repo ist neu und privat:
   `tony-stark-eth/cc-session-visualize-stream`).
6. Kevin antworten: höchstens 150 Wörter, deutsch, Link zur Seite, die drei
   wichtigsten Review-Punkte, Bitte um eine Nummer. Erwähnen: `.gitignore` im
   Homeserver-Repo ist geändert, aber nicht committet.

## Offene Entscheidungen (Kevin)

- Look: Nummer aus den zehn Vorschlägen, Mischen erlaubt.
- Detailstufe je Projekt (Vorschlag `labels`).
- Wiederholung alter Sessions von Anfang an im Stream (Vorschlag ja, aber erst
  nach Klärung im Review: alte Sessions entstanden vor den Regeln).

## Nach der Auswahl

M1 Ereignis-Kern (Adapter, Whitelist, Schwärzung, Wiederholung, Kanarien-Test)
mit Sonnet-Agents, Feature-Branch und PR. Vorher zwei Stunden Spike zu
AgentsTV und Pixel Agents (Parser, Lizenzen).

## Arbeitsweise

- Mechanische Schleifen an Sonnet-Agents (`delegieren`), Design und Review
  beim Lead.
- Nach jedem abgeschlossenen Block diese Datei aktualisieren und
  `mcp__home-kompakt__request_compact` aufrufen.
- Screenshots klein halten.
