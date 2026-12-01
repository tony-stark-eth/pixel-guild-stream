# Nächste Schritte

Stand: 2026-12-01. Phase M0 (Konzept, Review, zehn Looks). Noch kein Code, und
vor Kevins Look-Auswahl wird auch keiner geschrieben.

## Stand

- Konzept Fassung 2 mit eingearbeitetem Review: `docs/konzept.md`, `docs/review.md`.
- Zehn animierte SVG-Mockups in `docs/visual-proposals/mockups/`, Auswahlseite
  `docs/visual-proposals/index.html`, veröffentlicht als privates Artifact:
  https://claude.ai/artifact/S1XPBo6QiYN2TbTSX3HApn (erneut veröffentlichen mit
  demselben `file_path`, `root` = `docs/visual-proposals`).
- Empfehlung des Leads: 04 Raumschiff, dann 03 Gilde, 06 Fabrik bei sehr vielen
  Agents. Bleibender Fortschritt aus 10 lässt sich in jede Welt übernehmen.
- `~/Projects/.gitignore` schließt dieses Verzeichnis aus, dort nicht committet.
- Wartet auf Kevins Look-Auswahl.

## Offene Entscheidungen (Kevin)

- Look: Nummer aus den zehn Vorschlägen, Mischen erlaubt.
- Detailstufe je Projekt (Vorschlag `labels`).

## Nach der Auswahl

M1 Ereignis-Kern laut Konzept Abschnitt 8 (Container, Allowlist-Adapter, Whitelist,
Schwärzung, GitHub-Ereignisse, automatische Pause, Notschalter, Kanarien-Test)
mit Sonnet-Agents, Feature-Branch und PR. Vorher zwei Stunden Spike zu
AgentsTV und Pixel Agents (Parser, Lizenzen).

## Arbeitsweise

- Mechanische Schleifen an Sonnet-Agents (`delegieren`), Design und Review
  beim Lead.
- Nach jedem abgeschlossenen Block diese Datei aktualisieren und
  `mcp__home-kompakt__request_compact` aufrufen.
- Screenshots klein halten.
