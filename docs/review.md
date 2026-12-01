# Review des Konzepts

1. **Freitext vom Modell auf Stufe `labels`** (Privatsphäre, hoch). Agent-`description`, PR-Titel, `gitBranch` (in jedem Eintrag), Session-Titel, Dateinamen und das `description`-Feld jedes Bash-Aufrufs sind Freitext. "Belege 2022 prüfen" trifft kein Scanner-Muster. Über WebFetch kann eine fremde Seite diesen Text steuern (Web → Session → Stream). Fix: nur geschlossenes Vokabular: Agent-Typ aus fester Liste plus Nummer, Branch als Farbe, Dateiname nur aus `git ls-files` des öffentlichen Repos, PR-Titel nur aus der GitHub-API öffentlicher Repos.

2. **Prompts stehen nicht nur in `user`-Einträgen** (Privatsphäre, hoch). Gefunden: `last-prompt.lastPrompt`, `queue-operation.content`, `system` (scheduled_task_fire) mit `prompt`, `toolUseResult.prompt` bei Agent-Ergebnissen, `api-request-blob.message`, `attachment.rendered`, `session-owner` mit Konto-UUIDs. Fix: Allowlist pro Paar aus Typ und Feld, alles andere wird nicht deserialisiert. Die Kanarien-Datei legt Geheimnisse in jedes dieser Felder.

3. **Wiederholung alter Sessions** (Privatsphäre, hoch). Alte Transkripte entstanden ohne Wissen um den Stream. Bei 10- bis 60-facher Geschwindigkeit decken 30 s Puffer bis zu 30 min Session ab, und niemand sitzt am Notschalter. Fix: Wiederholung nur aus vorab geschwärzten Ereignisdateien, offline gesichtet und per Hash freigegeben. Nicht in den ersten Streams (Entscheidung 3 umdrehen).

4. **Notschalter setzt einen Menschen voraus** (Privatsphäre, hoch). Der Stream läuft nebenbei und headless. Watchtower startet Container bei Image-Updates neu, eine Pause im Speicher geht dabei verloren. Fix: automatisch pausieren bei unbekanntem Eintragstyp, neuer `version`, Scanner-Treffer oder Parserfehler. Freigabe nur manuell, Zustand in einer Host-Datei, Start immer pausiert, Container von Watchtower ausnehmen. Chat-Befehl an die User-ID binden.

5. **`never`-Liste widersprüchlich** (Privatsphäre, mittel). Prüft man als Präfix, blockieren `~` und `~/Projects` jedes Projekt. Prüft man exakt, kommt `~/Projects/private-project-a/belege` durch. Slugs sind verlustbehaftet (`/` und `.` werden `-`), und `-home-user-Projects` ist Präfix jedes Slugs. Fix: `never` als Präfix auf den realpath, `~` und `~/Projects` ausdrücklich nur exakt. Slugs nie per Präfix oder Teilstring zuordnen.

6. **Pfade außerhalb trotz passendem `cwd`** (Privatsphäre, mittel). `../private-project-a/x`, absolute `path`-Parameter bei Grep/Glob oder Symlinks im Projekt führen hinaus. Der Container kann Symlinks nicht auflösen. Fix: lexikalisch normalisieren, jedes `..` verwerfen, dazu die Liste aus Punkt 1.

7. **Mount zu breit** (Privatsphäre, mittel). Der Slug-Ordner enthält auch `memory/`, `tool-results/` (ausgelagerte Tool-Ausgaben) und `workflows/`. Fix: nur `*.jsonl` und `subagents/` einhängen, den Rest mit leerem tmpfs überdecken.

8. **OBS und Anwesenheit** (Privatsphäre, mittel). Ein versehentlicher Wechsel auf eine Desktop-Szene zeigt das Terminal, das VOD behält es. `OrderReceived` in Echtzeit verrät, wann jemand zu Hause ist. Fix: eigene Szenensammlung nur mit der Browser-Quelle, WebSocket auf 127.0.0.1, VODs aus, Aufträge gebündelt ohne Uhrzeit.

9. **Ereignisse, die sich nicht ableiten lassen** (Machbarkeit, hoch).
   - `TestsRan {ok, Zahl}`: Bash-Ergebnisse haben keinen Exit-Code, `is_error` war 15 von 794 mal true, 778 von 794 Befehlen enthalten `|`, `&&` oder `;` (`| tail` verschluckt den Status). Zahlen bräuchten `stdout`, das 5.3 verbietet.
   - `PrMerged`: `pr-link` und `gitOperation.pr.action` kennen nur "created". 439 `pr-link`-Einträge auf 21 PRs.
   - `AgentFinished`: `finished` fehlt oder ist null in 127 von 187 meta-Dateien. Brauchbar sind `task_notification`-Einträge und `status` im Agent-Ergebnis.
   - `OrderReceived`: Nur 37 von 205 Text-`user`-Einträgen sind menschlich (`turnOrigin`).
   - `parentAgentId` steht nur in 46 von 187 meta-Dateien.

   Fix: CI, Merges und Commits über die GitHub-API, Testzahlen streichen.

10. **Das Format ändert sich spürbar** (Machbarkeit, mittel). Eine Datei enthält drei Claude-Code-Versionen aus drei Tagen, Zeilen bis 975 KB. Fix: Version pro Zeile prüfen, Teilzeilen puffern, Längenlimit, bei unbekannter Version pausieren. Die "377 Agents" sind vermutlich Dateien: 187 meta plus 187 jsonl.

11. **Man sieht Bewegung, aber kein Ergebnis** (Zuschauer, hoch). 78 % der Werkzeugaufrufe sind Bash, die Figur steht meist an derselben Station, und "Agent 3 bearbeitet eine Datei" erklärt nichts. Die drei wirksamsten Änderungen:
    - Das Produkt zeigen: nach jedem Merge ein Screenshot der öffentlichen Staging-Version, Vorher und Nachher.
    - Von Kevin geschriebene Ziele mit Frist auf der Auftragstafel, etwa ein Countdown zu PoE2 1.0 am 11.12.
    - Chat-Befehle und Vorhersagen schon in M4, dazu klar "LIVE" oder "REPLAY".

12. **Reihenfolge der Meilensteine** (Umfang, mittel). M1 verarbeitet schon echte Sessions, also gehören Container, automatische Pause, Notschalter und GitHub-Ereignisse in M1. Zehn Looks auf drei kürzen. "Agent benennen" streichen (Zuschauertext im Bild braucht Moderation), Kommentator streichen.

13. **Headless-Betrieb unterschätzt** (Technik, mittel). Headless-Chromium ohne GPU rendert in Software. Three.js plus x264 in 1080p neben Plex-Transkodierung ruckelt. Fix: PixiJS festlegen, 720p30, OBS auf dem Desktop, bis M4 bewiesen ist. Ton über PulseAudio-Null-Sink früh testen.

## Entscheidungen des Leads

Das Review stammt von einem eigenen Agent (Opus), der das Konzept ohne
Vorwissen gelesen hat. Eingearbeitet in Fassung 2 von [konzept.md](konzept.md).

| Punkt | Entscheidung |
|---|---|
| 1 Freitext vom Modell | Übernommen. Kein Freitext aus Sessions im Bild, Stufe `text` gestrichen. Alle drei Repos sind öffentlich, Dateinamen aus `git ls-files` und PR-Titel aus der API sind damit unkritisch. |
| 2 Prompts in vielen Feldern | Übernommen. Allowlist aus Typ und Feld, Kanarien-Datei füllt jedes Textfeld. |
| 3 Wiederholung alter Sessions | Übernommen. Nur vorab geschwärzte, gesichtete Ereignisdateien, nicht in den ersten Streams. |
| 4 Notschalter ohne Mensch | Übernommen. Start pausiert, automatische Pause, Zustand auf dem Host, kein Watchtower. |
| 5 `never`-Liste | Übernommen. `never` als Präfix, `never_exact` für `~` und `~/Projects`, Slugs nur exakt. |
| 6 Pfade außerhalb | Übernommen. |
| 7 Mount zu breit | Übernommen. |
| 8 OBS und Anwesenheit | Übernommen. VODs bleiben nur anfangs aus, danach neu entscheiden. |
| 9 Nicht ableitbare Ereignisse | Übernommen. Ergebnisse kommen aus der GitHub-API, Testzahlen entfallen. |
| 10 Formatwechsel | Übernommen. Agent-Zahl auf 187 korrigiert. |
| 11 Kein Ergebnis sichtbar | Übernommen: Ergebniskarten, Ziele mit Frist aus der Konfiguration, Chat-Befehle in M4, LIVE/REPLAY im Bild. |
| 12 Reihenfolge | Größtenteils übernommen. Abgelehnt: zehn Looks auf drei kürzen. Kevin hat zehn zur Auswahl bestellt, drei sind als Favoriten markiert. Kommentator und "Agent benennen" gestrichen. |
| 13 Headless-Betrieb | Übernommen. PixiJS, 720p30, OBS auf dem Desktop bis M4. |

Nicht geprüft: Verhalten älterer Claude-Code-Versionen, Bedeutung von
`is_error`, Renderleistung headless, Parser und Lizenzen von AgentsTV und Pixel
Agents (Spike vor M1).
