# Nächste Schritte

Stand: 2026-12-01. M0 ist abgeschlossen, Kevin hat **Look 03 Abenteurergilde**
gewählt. M1 (Ereignis-Kern) läuft auf dem Branch `m1-event-core`.

## M1: Stand

- Gerüst und Verträge vom Lead (Commit 98279b1): `src/events.ts` (öffentliche
  Ereignisse), `src/raw.ts` (interne Fakten), `src/config/schema.ts`,
  `src/ports.ts` (Modulschnittstellen). Node 24 führt `.ts` direkt aus, zod 4,
  vitest 5, TypeScript 7.
- Vier Sonnet-Agents bauen parallel, ohne zu committen:
  `src/adapter` (Transkript-Tailer, Allowlist-Parser),
  `src/redact` (Schwärzung, Klassifizierer, Scanner),
  `src/github` + `src/gate` + `src/server`,
  `src/config` + `src/cli` + Dockerfile + Compose-Generator.

## M1: danach

1. Berichte lesen, Diffs je Modul selbst prüfen, `npm run check` im Hauptlauf.
   Vertragsänderungen an `raw.ts` abgleichen (der Adapter darf ergänzen).
2. Integration (Lead entwirft, Sonnet setzt um): `src/app.ts` verdrahtet
   Tailer → Redactor → Gate → Server; CLI-Befehle `run`, `tail`, `record`,
   `replay` (Wiederholung nur aus geschwärzten Ereignisdateien).
3. Kanarien-Test Ende zu Ende: synthetische Session mit Geheimnissen in jedem
   Textfeld läuft durch die ganze Pipeline, kein Treffer im Ausgang.
4. Probelauf mit einer echten, freigegebenen Session: lokale
   `stream.config.yaml` (nicht im Repo), `ccstream tail`. Ausgabe nur nach
   Ereignisarten zählen und stichprobenartig ansehen.
5. PR öffnen, CI grün, mergen. Konzept Abschnitt 8 aktualisieren.
6. `mcp__home-kompakt__request_compact` nach dem Merge.

## Danach: M2

Renderer-Ausschnitt im Gilden-Look (Konzept Abschnitt 10): PixiJS, 720p30, eine
Halle, Gildenmeister, Abenteurer aus einem Figuren-Baukasten, Stationen,
Auftragsbrett, Ticker. Gespeist aus einer aufgezeichneten Ereignisdatei.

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
