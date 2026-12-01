# Konzept: Claude-Code-Sessions als Live-Stream

Stand: 2026-12-01, Fassung 2 nach dem Review. Die Befunde und meine
Entscheidungen dazu stehen in [review.md](review.md), die Optikvorschläge in
[visual-proposals/](visual-proposals/).

## 1. Idee

Auf dem Homeserver laufen mehrere Claude-Code-Sessions gleichzeitig: Fable 5.2
als Lead, Sonnet-Agents für die mechanische Umsetzung. Dieses Projekt macht
ihre Arbeit sichtbar: Figuren laufen durch eine Szene, holen Aufträge ab, lesen,
schreiben, testen, liefern Pull Requests aus. Das Bild ist eine Browser-Seite,
die OBS als Browser-Quelle zu Twitch sendet.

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
   Berichte kommen zurück.
4. **Man sieht das Ergebnis**, nicht nur die Bewegung (Abschnitt 3).
5. **Echter Twitch-Chat** statt simuliertem, strikt als Einbahnstraße.

Vor M1 gibt es einen Spike von höchstens zwei Stunden: Transkript-Parser von
AgentsTV und Pixel Agents lesen, Lizenzen prüfen, brauchbare Ideen übernehmen.

## 3. Warum jemand zuschaut

Ein Terminal mit laufendem Text schaut niemand an. Figuren, die an einer
Station stehen, auch nicht lange: 78 % der Werkzeugaufrufe einer echten Session
sind Bash. Die Szene muss deshalb mehr liefern als Bewegung:

- **Lesbarkeit in fünf Sekunden.** Wer neu reinkommt, sieht: welches Projekt,
  welches Ziel, wer arbeitet woran. Dafür gibt es eine Auftragstafel, feste
  Stationen und einen Ticker.
- **Ziele mit Frist.** Die Ziele auf der Tafel schreibt Kevin selbst in die
  Konfiguration, zum Beispiel "PoE2 1.0 erscheint am 11.12." mit Countdown. Sie
  stammen nie aus einer Session.
- **Das Ergebnis zeigen.** Nach jedem Merge erscheint eine Ergebniskarte: PR-Titel
  und Umfang aus der GitHub-API, und wo es eine öffentliche Vorschau gibt, ein
  Bildschirmfoto vorher und nachher.
- **Einsatz und Auflösung.** CI rot oder grün, PR gemergt, ein Agent liefert
  seinen Bericht ab. Jedes dieser Ereignisse bekommt ein sichtbares und hörbares
  Signal.
- **Fortschritt, der bleibt.** Tageszähler (Commits, PRs, CI-Läufe, gestartete
  Agents) und etwas in der Welt, das mit der Arbeit wächst.
- **Kein toter Bildschirm.** Sessions warten oft. Dann laufen Leerlauf-Verhalten
  und die Höhepunkte des Tages. Im Bild steht immer klar "LIVE" oder "REPLAY".

Beteiligung kommt in M4: Chat-Befehle (`!focus poe2`, `!who`), Vorhersagen
("Wird die CI beim ersten Lauf grün?"), Kanalpunkte für feste Effekte (Konfetti,
Hut aus einer Liste). Zuschauer bringen keinen eigenen Text ins Bild. Der Chat
verändert nur die Darstellung. Es gibt keinen Weg vom Chat in eine Session.

## 4. Datenquellen

**Transkripte.** Claude Code schreibt jede Session als JSONL nach
`~/.claude/projects/<projekt-slug>/<session-id>.jsonl`. Subagents liegen unter
`<session-id>/subagents/agent-*.jsonl` mit einer `.meta.json` daneben. Wir lesen
nur mit, die Sessions brauchen keine Hooks.

**GitHub-API.** Alles, was ein Ergebnis ist, kommt von dort: Commits, PR
geöffnet und gemergt, CI-Läufe und ihr Status, PR-Titel, Branch-Namen. Die drei
Projekte sind öffentliche Repositories, diese Angaben sind also ohnehin
öffentlich.

Das Review hat an einer echten Session geprüft, was sich aus dem Transkript
verlässlich ableiten lässt:

| Angabe | Verlässlich aus | Nicht aus |
|---|---|---|
| Werkzeugart, Modell, Zeit | `assistant`-Einträge: `tool_use.name`, `message.model`, `timestamp` | |
| Agent gestartet, Typ, Modell | `subagents/*.meta.json`: `agentType`, `model`, `spawnDepth` | `parentAgentId` (nur in 46 von 187 Dateien) |
| Agent fertig | `task_notification`-Einträge, `status` im Agent-Ergebnis | `finished` (fehlt in 127 von 187) |
| Auftrag von einem Menschen | `user`-Einträge mit `turnOrigin` Mensch (37 von 205) | alle `user`-Einträge |
| Kontext verdichtet | `system`: `compact_boundary` | |
| Tests bestanden, Zahl | GitHub-CI | Bash-Ergebnis (kein Exit-Code, Pipes verschlucken den Status) |
| PR gemergt | GitHub-API | `pr-link` (kennt nur "erstellt", 439 Einträge auf 21 PRs) |

Das Format ist intern und ändert sich: Eine Datei enthielt drei Claude-Code-
Versionen aus drei Tagen und Zeilen bis 975 KB, die größte Session hat 289 MB.
Der Adapter liest ab einem gemerkten Byte-Offset, puffert Teilzeilen, hat ein
Längenlimit und prüft die Version jeder Zeile. Echte Transkripte kommen nie ins
Repository, getestet wird mit synthetischen Dateien.

## 5. Privatsphäre

Der Stream ist öffentlich und nicht rückholbar. In den Transkripten stehen
Prompts, Dateiinhalte, Pfade mit Klarnamen, API-Schlüssel und in einer Session
Steuerdaten. Der Grundsatz: **Aus einer Session kommt kein Freitext ins Bild.**
Was Text ist, stammt aus einer festen Liste, aus Kevins Konfiguration oder aus
der öffentlichen GitHub-API.

### 5.1 Whitelist für Projekte und Sessions

Standard ist "nichts". Nur was in der Konfiguration steht, wird geöffnet.

```yaml
# stream.config.yaml
projects:
  - path: ~/Projects/poe2-ai-build-planner
    repo: tony-stark-eth/poe2-ai-build-planner   # muss öffentlich sein
    label: PoE2 Build Planner
    theme: forge
    detail: labels      # abstract | labels
    sessions: tagged    # tagged | all | [session-id, ...]
    goals:
      - text: PoE2 1.0 launch
        due: 2026-12-11
  - path: ~/Projects/tcg-scanner
    repo: tony-stark-eth/tcg-scanner
    label: TCG Scanner
    theme: cardshop
    detail: labels
    sessions: tagged
  - path: ~/Projects/news-aggregator
    repo: tony-stark-eth/news-aggregator
    label: News Aggregator
    theme: newsroom
    detail: labels
    sessions: tagged

never:                  # Präfix auf den aufgelösten Pfad, schlägt die Whitelist
  - ~/Projects/private-project-a
  - ~/Projects/private-project-b
never_exact:            # nur genau dieses Verzeichnis, nicht seine Unterordner
  - ~/Projects          # der Homeserver selbst (Memory enthält Zugangsdaten)
  - "~"
```

- Ein Eintrag gilt nur, wenn der Ordner-Slug **genau** dem Slug des
  freigegebenen Pfads entspricht und das `cwd`-Feld der Zeile dazu passt. Slugs
  werden nie per Präfix oder Teilstring zugeordnet, denn `-home-user-Projects`
  ist Präfix jedes Projekt-Slugs.
- `sessions: tagged` ist der Standard: Eine Session erscheint erst, wenn Kevin
  sie mit `ccstream show <id>` freigibt. Eine neue Session in einem
  freigegebenen Projekt startet nicht von selbst im Stream.
- `ccstream sessions` listet, was sichtbar wäre. `ccstream hide <id>` nimmt eine
  Session sofort raus.

### 5.2 Der Prozess kann den Rest nicht lesen

Der Collector läuft im Container, von Anfang an (M1). Eingehängt werden je
freigegebenem Projekt nur die `*.jsonl` und `subagents/`, schreibgeschützt.
`memory/`, `tool-results/` und `workflows/` bleiben draußen. Die Steuer-Session
ist für den Prozess nicht vorhanden. Watchtower lässt den Container in Ruhe.

### 5.3 Schwärzung durch Aufbau

Der Parser liest eine **Allowlist aus Paaren von Eintragstyp und Feld**. Alles
andere wird nicht deserialisiert. Das ist nötig, weil Prompts an vielen Stellen
stehen: `last-prompt`, `queue-operation.content`, geplante Aufgaben,
Agent-Ergebnisse, `api-request-blob`, `attachment.rendered`.

| Stufe | Was der Stream sieht |
|---|---|
| `abstract` | Art des Werkzeugs und Zähler ("sonnet-3 schreibt") |
| `labels` | dazu: Dateiname, wenn er in `git ls-files` des öffentlichen Repos steht; PR-Nummer, PR-Titel und Branch aus der GitHub-API; Befehlsart aus fester Liste (`git commit`, `make test`) |

Feste Regeln auf beiden Stufen:

- **Agent-Namen** sind Typ aus fester Liste plus Nummer (`sonnet-3`,
  `explore-1`). Die Kurzbeschreibung eines Agents, der Session-Titel und das
  Beschreibungsfeld von Bash-Aufrufen sind Freitext vom Modell und werden nie
  gezeigt. Eine per WebFetch gelesene Seite könnte sie sonst steuern.
- **Prompts** werden nie gezeigt. Aufträge erscheinen gebündelt und ohne
  Uhrzeit, damit der Stream nicht verrät, wann jemand am Rechner sitzt.
- **Bash**: nur das klassifizierte Verb, nie Argumente, nie Ausgaben.
- **Pfade** werden lexikalisch normalisiert. Enthält ein Pfad `..` oder liegt er
  außerhalb des Projekts, heißt er "außerhalb" und hat keinen Namen.
- **Dateiinhalte, Tool-Ergebnisse, Denkblöcke** werden nicht gelesen.
- Jede Zeichenkette läuft zusätzlich durch einen Scanner (Token-Muster, JWT,
  E-Mail, IP, Home-Pfad, Sperrliste). Ein Treffer verwirft das Feld und löst
  die automatische Pause aus.

Eine Stufe `text` mit Zusammenfassungen gibt es nicht mehr.

### 5.4 Verzögerung, automatische Pause, Notschalter

- Ereignisse warten 30 Sekunden im Puffer.
- Der Stream **startet pausiert** und pausiert von selbst bei: unbekanntem
  Eintragstyp, neuer Claude-Code-Version (Haupt- und Nebenversion, Patch-Stände
  laufen durch), Scanner-Treffer, Parserfehler.
- Freigegeben wird nur von Hand. Der Zustand steht in einer Datei auf dem Host
  und übersteht Neustarts.
- Notschalter: Tastenkürzel, CLI, Chat-Befehl (an Kevins Twitch-User-ID
  gebunden). Er leert den Puffer und zeigt die Pausenszene.

### 5.5 Kanarien-Test

Eine synthetische Session legt erfundene Geheimnisse (Schlüssel, IBAN, Adresse,
Steuer-ID, Pfade außerhalb) in **jedes** Feld, in dem Text stehen kann. Sie läuft
bei jedem CI-Lauf durch die Pipeline. Taucht eine dieser Zeichenketten im Ausgang
auf, schlägt der Build fehl.

### 5.6 OBS und Wiederholungen

- Eigene OBS-Szenensammlung, die nur die Browser-Quelle enthält. Der WebSocket
  hört auf 127.0.0.1. VODs bleiben aus, bis mehrere Streams ohne Vorfall
  gelaufen sind.
- Alte Sessions entstanden, bevor es diese Regeln gab. Gestreamt werden deshalb
  nie alte Transkripte, sondern nur **vorab geschwärzte Ereignisdateien**, die
  Kevin offline gesichtet und per Hash freigegeben hat. In den ersten Streams
  gibt es keine Wiederholungen. Als Entwicklungswerkzeug läuft die Wiederholung
  nur lokal.

## 6. Ereignismodell

Der Renderer kennt keine Transkripte, nur diese Ereignisse:

| Ereignis | Quelle | Im Bild |
|---|---|---|
| `SessionStarted` / `SessionIdle` / `SessionEnded` | Transkript: erste Zeile, Zeitlücken | Projekt-Ort erwacht, schläft ein |
| `OrderReceived` | Transkript: `turnOrigin` Mensch, gebündelt | Auftrag landet auf der Tafel |
| `AgentSpawned` {Typ, Nummer, Modell, Tiefe} | `meta.json` | Figur betritt die Szene |
| `AgentFinished` {ok} | `task_notification`, Ergebnis-`status` | Figur bringt Bericht zum Lead |
| `ToolStarted` / `ToolFinished` {Art, Label?} | `tool_use` | Figur geht zur Station |
| `Thinking` {Dauer} | Metadaten des Denkblocks | Denkblase |
| `MessageSent` {von, an} | `SendMessage` | Bote, Funkspruch |
| `TestsStarted` | klassifizierter Bash-Aufruf | Figur am Prüfstand |
| `CiFinished` {ok} | GitHub-API | Ampel, Jubel, Alarm |
| `CommitPushed`, `PrOpened`, `PrMerged` {Nummer, Titel, Umfang} | GitHub-API | Paket, Auslieferung, Ergebniskarte |
| `ContextCompacted` | `compact_boundary` | Lead ruht kurz |
| `WebLookup` | WebSearch, WebFetch (ohne Ziel) | Fernrohr, Funkmast |

Werkzeug-Arten: lesen, suchen, schreiben, ausführen, testen, web, git,
delegieren, nachricht, sonstiges. Weil Bash dominiert, wird "ausführen" über die
Befehlsart weiter aufgeteilt (bauen, testen, git, Container, sonstiges), damit
die Figuren nicht immer an derselben Station stehen.

## 7. Architektur

```
Transkripte (nur freigegebene, read-only)      GitHub-API (öffentliche Repos)
   │                                                │
   ▼                                                ▼
Adapter (Allowlist) ──► Schwärzung ──► Puffer 30 s + Pause ──► WebSocket (lokal)
                                                                  │
                                       Regie (Fokus, Höhepunkte) ◄┤
                                                                  ▼
                                                    Renderer (Browser, 720p30)
                                                                  │
                                                        OBS-Browser-Quelle ──► Twitch
```

- **Sprache**: TypeScript durchgehend, Node 24. Collector und Renderer teilen
  sich die Ereignis-Typen (zod-Schemas).
- **Renderer**: 2D mit Canvas (ohne PixiJS, Begründung in `docs/m2-renderer.md`), 720p bei 30 Bildern. Kein 3D: Headless-Chromium
  auf dem Server rendert ohne GPU.
- **Regie**: bewertet Ereignisse und wählt, welches Projekt im Fokus ist. Bei
  vielen Agents bündelt sie zu Gruppen.
- **Betrieb**: OBS auf dem Desktop mit der Seite als Browser-Quelle. Headless
  vom Server erst, wenn M4 gezeigt hat, dass Bild und Ton dort flüssig laufen.
- **Grafik und Ton**: selbst erzeugt oder CC0. Keine fremde Musik (DMCA).
- **Sprache im Bild**: Englisch, wenig Text, viele Symbole.

## 8. Meilensteine

| # | Inhalt | Fertig, wenn |
|---|---|---|
| M0 | Konzept, Review, zehn Looks | erledigt: Abenteurergilde |
| M1 | Ereignis-Kern: Adapter mit Allowlist, Whitelist, Schwärzung, GitHub-Ereignisse, automatische Pause, Notschalter, `ccstream tail`, Container-Setup | erledigt am 2026-12-01: Kanarien-Test grün, zwei echte Sessions liefen als geschwärzter Strom (48.000 Ereignisse, kein Treffer bei der Lecksuche). Das Container-Image ist noch nicht gebaut und getestet. |
| M2 | Renderer-Ausschnitt im gewählten Look: ein Projekt, Lead, Arbeiter, Stationen, Ticker, Auftragstafel | zehn Minuten lokale Wiederholung sehen gut aus. **Erledigt 2026-12-01** |
| M3 | Live-Betrieb: mehrere Projekte, Regie, Ergebniskarten, Leerlauf | ein Abend lokal aufgezeichnet, ohne Leck und ohne toten Bildschirm |
| M4 | Stream-Paket: OBS-Szene, Ton, Höhepunkte, Chat-Befehle, Vorhersagen | erster öffentlicher Stream |
| M5 | Kanalpunkte, freigegebene Wiederholungen, Headless-Betrieb | Stream läuft ohne Desktop |

Arbeitsweise: Fable plant und prüft, Sonnet-Agents setzen um. Feature-Branch,
PR, CI grün, dann Merge.

## 9. Risiken

| Risiko | Antwort |
|---|---|
| Leck privater Daten | Abschnitt 5, Kanarien-Test, Probelauf, Start pausiert |
| Transkript-Format ändert sich | Adapter-Schicht, Version pro Zeile, Pause bei Unbekanntem |
| Langweilig, wenn nichts läuft | Ergebniskarten, Ziele mit Frist, Höhepunkte, Leerlauf |
| Viele Agents im Bild (eine Session hatte 187) | Regie bündelt: Gruppen, Zähler, nur die aktiven als Figuren |
| Aufwand für Grafik | Look nach Machbarkeit wählen, Figuren aus wenigen Bausteinen |
| GitHub-API-Limit | ein Abruf je Repo pro Minute, bedingte Anfragen |

## 10. Look: Abenteurergilde

Gewählt am 2026-12-01 aus zehn Vorschlägen (Look 03). Fantasy-Gildenhalle in
16-Bit-Anmutung, eigene Figuren, kein fremdes Spiel als Vorlage.

| In der Session | In der Gilde |
|---|---|
| Lead (Fable) | Gildenmeister am Pult |
| Subagent | Abenteurer. Die Klasse folgt der Arbeit, nicht dem Modell. |
| Auftrag, Ziel mit Frist | Zettel am Auftragsbrett, Sanduhr |
| lesen, suchen | Bibliothek (Schreiber) |
| schreiben | Schmiede (Schmied) |
| testen | Übungspuppe im Hof (Kämpfer) |
| ausführen, bauen, Container | Alchemieküche (Alchemist) |
| web | Rabenturm, Kristallkugel (Späher) |
| git, PR | Karren am Tor, Truhe |
| Nachricht | Bote |
| delegieren | Gildenmeister überreicht eine Schriftrolle |
| CI grün, CI rot | Fanfare und Banner, Alarmglocke |
| PR gemergt | Truhe öffnet sich, Ergebniskarte, Trophäe an der Wand |
| Kontext verdichtet | Gildenmeister meditiert |
| Leerlauf | Kaminfeuer, Würfelspiel |
| Projekt | eigene Halle: Schmiedehalle (PoE2), Kartenarchiv (TCG), Heroldsstube (News) |

Die Trophäenwand ist der bleibende Fortschritt: Jeder gemergte PR hinterlässt
etwas in der Halle.

Die Gilde ist der grafisch aufwendigste Look. M2 beginnt deshalb mit einem
Figuren-Baukasten (ein Körper, tauschbare Hüte, Werkzeuge und Farben) statt mit
einzeln gezeichneten Klassen.

## 11. Offene Entscheidungen

1. Detailstufe je Projekt. Vorschlag: `labels` für alle drei, weil alle drei
   Repositories öffentlich sind.
