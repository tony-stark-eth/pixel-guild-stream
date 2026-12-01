# Nächste Schritte

Stand: 2026-12-01. M0 und M1 sind abgeschlossen. Look: **03 Abenteurergilde**.
Als Nächstes M2 (Renderer-Ausschnitt).

## M1: Ergebnis

- Pipeline: `src/adapter` (Tailer, Allowlist-Parser) → `src/redact` (Schwärzung)
  → `src/gate` (Puffer, Pause) → `src/server` (WebSocket) bzw. `tail`.
  `src/github` liefert PRs, Commits, CI und die Liste verfolgter Dateien.
  Verdrahtung in `src/app.ts`, CLI in `src/cli`. Verträge: `src/events.ts`,
  `src/raw.ts`, `src/ports.ts`.
- 204 Tests, darunter `tests/e2e/canary.test.ts` (Geheimnisse in jedem Textfeld).
- Probelauf mit zwei echten Sessions (poe2, tcg), lokal: rund 48.000 Ereignisse,
  Lecksuche ohne Treffer. Verteilung der Werkzeugarten: 52 % "run", danach
  search, read, git, container, write.
- Lokal, nicht im Repo: `stream.config.yaml` (alle Projekte `tagged`, nichts
  freigegeben) und `recordings/poe2-probe.ndjson` (20.000 geschwärzte Ereignisse
  als Futter für M2; nicht streamen, bevor Kevin sie gesichtet hat).

## M1: offen geblieben

- Container-Image nie gebaut: `docker build` und ein Lauf mit der erzeugten
  Compose-Datei stehen aus (vor dem ersten echten Stream nötig, nicht für M2).
- `record` lieferte beim ersten Versuch eine leere Datei, `tail --json` im
  selben Zustand lief. Ursache unklar, vor M3 nachstellen.
- GitHub-Ereignisse sind nur gegen eine nachgebaute API getestet, nicht live.
- Ältere Transkripte (Claude Code 2.1.92) haben keinen Marker für menschliche
  Eingaben; dort entstehen keine `order.received`.
- `session.ended` nach 30 Minuten Ruhe, Wert ist fest verdrahtet (Option
  `endedSeconds`), nicht in der Konfiguration.

## M2: Plan

Renderer-Ausschnitt im Gilden-Look (Konzept Abschnitt 10).

1. `web/` mit Vite und PixiJS, 1280×720 bei 30 Bildern. Verbindet sich per
   WebSocket mit `ccstream replay recordings/poe2-probe.ndjson --speed 20`.
2. Figuren-Baukasten zuerst: ein Körper, tauschbare Hüte, Werkzeuge, Farben;
   Lauf-Animation in zwei Richtungen. Gildenmeister als eigene Figur.
3. Eine Halle (Schmiedehalle, PoE2) mit Stationen laut Zuordnungstabelle,
   Auftragsbrett mit Zielen aus dem Snapshot, Ticker.
4. Regie-Grundlage: Was tun bei 50 gleichzeitigen Agents (Gruppen, Zähler).
5. Fertig, wenn zehn Minuten Wiederholung gut aussehen. Dann Screenshot oder
   kurzes Video an Kevin (Push-Nachricht).

Grafik: selbst erzeugt, kein fremdes Asset-Paket. Design macht der Lead,
Umsetzungsschleifen Sonnet-Agents.

## Offene Entscheidungen (Kevin)

- Detailstufe je Projekt (Vorschlag `labels`).

## Verweise

- Auswahlseite der zehn Looks: https://claude.ai/artifact/S1XPBo6QiYN2TbTSX3HApn
- `~/Projects/.gitignore` schließt dieses Verzeichnis aus, dort nicht committet.

## Arbeitsweise

- Mechanische Schleifen an Sonnet-Agents (`delegieren`), Design und Review
  beim Lead.
- Nach jedem abgeschlossenen Block diese Datei aktualisieren und
  `mcp__home-kompakt__request_compact` aufrufen.
- Screenshots klein halten.
