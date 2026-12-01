# Konzept: Claude-Code-Sessions als Live-Stream

Stand: 2026-12-01, Entwurf vor der Umsetzung. Review-Ergebnisse stehen in
[review.md](review.md), die Optikvorschläge in
[visual-proposals/](visual-proposals/).

## 1. Idee

Auf dem Homeserver laufen mehrere Claude-Code-Sessions gleichzeitig: Fable 5.2
als Lead, Sonnet-Agents für die mechanische Umsetzung. Dieses Projekt macht
ihre Arbeit sichtbar: Figuren laufen durch eine Szene, holen Aufträge ab, lesen,
schreiben, testen, liefern Pull Requests aus. Das Bild ist eine Browser-Seite in
1920×1080, die OBS als Browser-Quelle zu Twitch sendet.

Ziel ist ein Stream, den man nebenbei laufen lässt und bei dem man trotzdem
versteht, was gerade passiert und warum es spannend ist.

## 2. Was es schon gibt

| Projekt | Was es macht | Was fehlt |
|---|---|---|
| Pixel Agents (pablodelucca) | VS-Code-Erweiterung, Agents als Pixel-Figuren im Büro | kein Stream, keine Schwärzung, ein Projekt |
| AgentsTV (andrewle8) | Web-Visualizer im Twitch-Look, simulierter Chat, Kommentator | Chat ist simuliert, keine Whitelist, zeigt Rohtexte |
| Claude Quest, pixtuoid, claude-office, Termi Protocol | Varianten in Pixel, Terminal, 3D | wie oben |

Das Pixel-Büro ist also besetzt. Unser Unterschied:

1. **Sicher streambar.** Whitelist und Schwärzung sind der Kern, kein Zusatz.
2. **Mehrere echte Projekte als Welt.** TCG Scanner, News Aggregator und PoE2
   Build Planner sind eigene Orte mit eigenem Thema.
3. **Lead und Arbeiter als Geschichte.** Fable verteilt, Sonnets setzen um,
   Berichte kommen zurück. Das ist die Hierarchie, die man in den Transkripten
   tatsächlich sieht.
4. **Echter Twitch-Chat** statt simuliertem, strikt als Einbahnstraße.
5. **Läuft ohne Desktop** vom Homeserver, auch als Wiederholung alter Sessions.

Vor M1 gibt es einen Spike von höchstens zwei Stunden: Transkript-Parser von
AgentsTV und Pixel Agents lesen, Lizenzen prüfen, brauchbare Ideen übernehmen.

## 3. Warum jemand zuschaut

Ein Terminal mit laufendem Text schaut niemand an. Die Szene muss vier Dinge
liefern:

- **Lesbarkeit in fünf Sekunden.** Wer neu reinkommt, sieht: welches Projekt,
  welches Ziel, wer arbeitet woran. Dafür gibt es eine Auftragstafel (aktuelles
  Ziel je Projekt), feste Stationen und einen Ticker.
- **Einsatz und Auflösung.** Tests rot oder grün, CI schlägt fehl, PR wird
  gemergt, ein Agent liefert seinen Bericht ab. Jedes dieser Ereignisse bekommt
  ein sichtbares und hörbares Signal.
- **Fortschritt, der bleibt.** Tageszähler (Commits, Tests, PRs, gestartete
  Agents) und etwas in der Welt, das mit der Arbeit wächst. Wer morgen
  wiederkommt, sieht einen Unterschied.
- **Kein toter Bildschirm.** Sessions warten oft. Dann laufen Leerlauf-Verhalten
  (Kaffee, Kartenspiel), die Höhepunkte des Tages oder eine alte Session im
  Zeitraffer.

Später kommt Beteiligung dazu: Chat-Befehle (`!focus poe2`, `!who`), Kanalpunkte
(Konfetti, Hut für einen Agent, Agent benennen), Vorhersagen ("Werden die Tests
beim ersten Lauf grün?"). Der Chat verändert nur das Bild. Es gibt keinen Weg
vom Chat in eine Session, also auch keine Prompt Injection.

## 4. Datenquelle

Claude Code schreibt jede Session als JSONL nach
`~/.claude/projects/<projekt-slug>/<session-id>.jsonl`. Subagents liegen unter
`<session-id>/subagents/agent-*.jsonl` mit einer `.meta.json` daneben.

Geprüft an einer echten Session (nur Struktur, keine Inhalte):

| Quelle | Felder, die wir nutzen |
|---|---|
| `assistant`-Einträge | `message.model`, `tool_use.name`, `cwd`, `gitBranch`, `isSidechain`, `timestamp` |
| `subagents/*.meta.json` | `agentType`, `description`, `model`, `parentAgentId`, `spawnDepth`, `finished` |
| `system`-Einträge | `compact_boundary`, `turn_duration`, `scheduled_task_fire` |
| `pr-link` | `prNumber`, `prRepository`, `prUrl` |
| `custom-title.json` | Titel der Session |

Wir lesen die Dateien nur mit, die Sessions merken davon nichts und brauchen
keine Hooks. Die größte Session hat 289 MB, deshalb wird ab einem gemerkten
Byte-Offset zeilenweise gelesen und nie die ganze Datei geladen.

Das Format ist intern und ändert sich mit Claude-Code-Versionen. Der Adapter ist
deshalb eine eigene Schicht, ignoriert Unbekanntes und hat Tests mit
synthetischen Beispieldateien. Echte Transkripte kommen nie ins Repository.

## 5. Privatsphäre

Der Stream ist öffentlich und nicht rückholbar. In den Transkripten stehen
Prompts, Dateiinhalte, Pfade mit Klarnamen, API-Schlüssel und in einer Session
Steuerdaten. Deshalb fünf Schichten, jede für sich ausreichend gegen den
Normalfall:

### 5.1 Whitelist für Projekte und Sessions

Standard ist "nichts". Nur was in der Konfiguration steht, wird überhaupt
geöffnet.

```yaml
# stream.config.yaml
projects:
  - path: ~/Projects/poe2-ai-build-planner
    label: PoE2 Build Planner
    theme: forge
    detail: labels      # abstract | labels | text
    sessions: all       # all | tagged | [session-id, ...]
  - path: ~/Projects/tcg-scanner
    label: TCG Scanner
    theme: cardshop
    detail: labels
    sessions: tagged    # nur Sessions, deren Titel den Marker trägt
  - path: ~/Projects/news-aggregator
    label: News Aggregator
    theme: newsroom
    detail: labels
    sessions: all

never:                  # schlägt die Whitelist, geprüft am aufgelösten Pfad
  - ~/Projects/private-project-a
  - ~/Projects/private-project-b
  - ~/Projects          # der Homeserver selbst (Memory enthält Zugangsdaten)
  - ~
```

- Ein Eintrag gilt nur, wenn Verzeichnis-Slug **und** das `cwd`-Feld jedes
  einzelnen Eintrags zum freigegebenen Pfad passen. Wechselt eine Session das
  Verzeichnis, verstummt sie.
- `sessions: tagged` gibt eine Session erst frei, wenn ihr Titel einen Marker
  trägt. So startet eine neue Session in einem freigegebenen Projekt nicht
  automatisch im Stream.
- `ccstream sessions` listet, was gerade sichtbar wäre. `ccstream hide <id>`
  nimmt eine Session sofort raus.

### 5.2 Der Prozess kann den Rest nicht lesen

Der Collector läuft im Container. Eingehängt werden nur die Transkript-Ordner
der freigegebenen Projekte, schreibgeschützt. Die Steuer-Session liegt außerhalb
und ist für den Prozess nicht vorhanden. Ein Fehler in der Whitelist-Logik
reicht damit nicht für ein Leck.

### 5.3 Schwärzung durch Aufbau

Aus einem Transkript-Eintrag wird ein typisiertes Ereignis mit festen Feldern.
Freitext verlässt den Collector nie ungeprüft. Es gibt drei Stufen je Projekt:

| Stufe | Was der Stream sieht |
|---|---|
| `abstract` | nur Art des Werkzeugs und Zähler ("Agent 3 bearbeitet eine Datei") |
| `labels` | dazu Dateiname relativ zum Projekt, Agent-Kurzbeschreibung, PR-Nummer und -Titel, Befehlsart (`git commit`, `make test`) |
| `text` | dazu kurze Zusammenfassungen. Erst nach einem eigenen Sicherheitsreview. |

Feste Regeln auf allen Stufen:

- **Prompts des Nutzers** werden nie gezeigt. Sichtbar ist nur, dass ein neuer
  Auftrag kam.
- **Bash**: nur das klassifizierte Verb, nie Argumente, nie Ausgaben.
- **Pfade** nur relativ zum Projekt. Alles außerhalb heißt "außerhalb" und hat
  keinen Namen. Das betrifft auch `~/.claude` und Memory-Dateien.
- **Dateiinhalte, Tool-Ergebnisse, Denkblöcke** werden nicht gelesen.
- Jede Zeichenkette läuft zusätzlich durch einen Scanner (Token-Muster, JWT,
  E-Mail, IP, Home-Pfad, Namen aus einer Sperrliste). Ein Treffer verwirft das
  Feld, er wird nicht maskiert.

### 5.4 Verzögerung und Notschalter

Ereignisse warten 30 Sekunden in einem Puffer, bevor sie gezeichnet werden. Ein
Notschalter (Tastenkürzel, CLI, Chat-Befehl des Streamers) leert den Puffer und
zeigt eine Pausenszene.

### 5.5 Kanarien-Test

Eine synthetische Session voller erfundener Geheimnisse (Schlüssel, IBAN,
Adresse, Steuer-ID, Pfade außerhalb) läuft bei jedem CI-Lauf durch die Pipeline.
Taucht eine dieser Zeichenketten im Ausgang auf, schlägt der Build fehl. Vor dem
ersten echten Stream gibt es zusätzlich einen Review durch einen eigenen Agent
und einen Probelauf, der nur lokal aufgezeichnet wird.

## 6. Ereignismodell

Der Renderer kennt keine Transkripte, nur diese Ereignisse:

| Ereignis | Aus | Im Bild |
|---|---|---|
| `SessionStarted` / `SessionIdle` / `SessionEnded` | erster Eintrag, Zeitlücken | Projekt-Ort erwacht, schläft ein |
| `OrderReceived` | Nutzer-Eintrag (ohne Text) | Auftrag landet auf der Tafel |
| `AgentSpawned` {Name, Modell, Typ, Eltern} | `meta.json` | Figur betritt die Szene |
| `AgentFinished` {ok} | `finished` | Figur bringt Bericht zum Lead, geht ab |
| `ToolStarted` / `ToolFinished` {Art, Label?} | `tool_use`, Ergebnis-Status | Figur geht zur Station und arbeitet |
| `Thinking` {Dauer} | Denkblock-Metadaten | Denkblase |
| `MessageSent` {von, an} | `SendMessage` | Bote, Brief, Funkspruch |
| `TestsRan` {ok, Zahl?} | klassifizierter Bash-Aufruf plus Status | Ampel, Jubel, Alarm |
| `CommitCreated`, `PrOpened`, `PrMerged` | Bash-Klassifizierung, `pr-link`, `gh` | Paket, Auslieferung, Feuerwerk |
| `ContextCompacted` | `compact_boundary` | Lead meditiert kurz |
| `WebLookup` | WebSearch, WebFetch | Fernrohr, Funkmast |

Werkzeug-Arten: lesen, suchen, schreiben, ausführen, testen, web, git,
delegieren, nachricht, sonstiges. Jede Art hat eine feste Station.

Derselbe Ereignisstrom speist Live-Betrieb und Wiederholung. Die Wiederholung
liest alte Transkripte in 10- bis 60-facher Geschwindigkeit. Sie ist zugleich
das Entwicklungswerkzeug für den Renderer.

## 7. Architektur

```
Transkripte (nur freigegebene, read-only)
   │
   ▼
Collector ──► Adapter ──► Schwärzung ──► Puffer (30 s) ──► WebSocket
                                                            │
                                 Regie (Fokus, Höhepunkte) ◄┤
                                                            ▼
                                              Renderer (Browser, 1080p)
                                                            │
                                                  OBS-Browser-Quelle ──► Twitch
```

- **Sprache**: TypeScript durchgehend, Node 24. Collector und Renderer teilen
  sich die Ereignis-Typen (zod-Schemas).
- **Renderer**: 2D mit PixiJS, 3D mit Three.js. Die Wahl fällt mit dem Look.
- **Regie**: bewertet Ereignisse und wählt, welches Projekt im Fokus ist.
- **Betrieb**: zuerst lokale Seite als Browser-Quelle in OBS. Später Container
  auf dem Homeserver mit Headless-Chromium und ffmpeg direkt zu Twitch.
- **Grafik und Ton**: selbst erzeugt oder CC0. Keine fremde Musik (DMCA).
- **Sprache im Bild**: Englisch, wenig Text, viele Symbole.

## 8. Meilensteine

| # | Inhalt | Fertig, wenn |
|---|---|---|
| M0 | Konzept, Review, zehn Looks | Look gewählt |
| M1 | Ereignis-Kern: Adapter, Whitelist, Schwärzung, Wiederholung, `ccstream tail` | Kanarien-Test grün, echte Session läuft als geschwärzter Strom im Terminal |
| M2 | Renderer-Ausschnitt im gewählten Look: ein Projekt, Lead, Arbeiter, fünf Stationen, Ticker | zehn Minuten Wiederholung sehen gut aus |
| M3 | Live-Betrieb: mehrere Projekte, Regie, Puffer, Notschalter | ein Abend lokal aufgezeichnet, ohne Leck und ohne toten Bildschirm |
| M4 | Stream-Paket: OBS-Szene, Ton, Leerlauf, Höhepunkte, Headless-Betrieb | erster öffentlicher Stream |
| M5 | Twitch-Beteiligung, Kommentator | Chat-Befehle und Kanalpunkte laufen |

Arbeitsweise: Fable plant und prüft, Sonnet-Agents setzen um. Feature-Branch,
PR, CI grün, dann Merge.

## 9. Risiken

| Risiko | Antwort |
|---|---|
| Leck privater Daten | die fünf Schichten aus Abschnitt 5, Kanarien-Test, Probelauf |
| Transkript-Format ändert sich | Adapter-Schicht, tolerantes Parsen, Versionsfeld auswerten |
| Langweilig, wenn nichts läuft | Wiederholung, Höhepunkte, Leerlauf-Verhalten |
| Zu viele Agents im Bild (eine Session hatte 377) | Regie bündelt: Gruppen, Zähler, nur die aktiven als Figuren |
| Aufwand für Grafik | Look nach Machbarkeit wählen, Figuren aus wenigen Bausteinen |
| Kosten eines KI-Kommentators | zuerst Textbausteine, Modell erst in M5 und nur auf geschwärzten Ereignissen |

## 10. Offene Entscheidungen

1. Welcher Look (siehe Optikvorschläge).
2. Detailstufe je Projekt. Vorschlag: `labels` für alle drei.
3. Ob die Wiederholung alter Sessions von Anfang an Teil des Streams ist.
   Vorschlag: ja.
