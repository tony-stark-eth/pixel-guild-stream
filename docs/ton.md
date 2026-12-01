# Ton der Gildenszene

Alles wird im Browser mit WebAudio erzeugt: keine Audiodatei, kein fremdes
Material. Der Ton hängt wie die Painter nur an `FrameView`
(`web/src/view.ts`); er sieht nie ein Ereignis.

## Aufbau

| Datei | Inhalt | DOM |
|---|---|---|
| `web/src/audio/cues.ts` | leitet aus zwei aufeinanderfolgenden Bildern ab, was klingen soll; begrenzt die Dichte | nein |
| `web/src/audio/tune.ts` | Tavernenmusik als Notenfolge: Phrasen, Takt für Takt geplant (Seed) | nein |
| `web/src/audio/conductor.ts` | Spielart und Pegel aus `FrameView`, Siegesakkord, Ducking | nein |
| `web/src/audio/music.ts` | Klang der Musik: Laute, Flöte, Trommel, Tamburin | ja |
| `web/src/audio/voices.ts` | Synthese der Einzelklänge | ja |
| `web/src/audio/beds.ts` | einmal berechnete Schleifen (Knistern, Raum, Kessel), Hall-Impuls | ja |
| `web/src/audio/index.ts` | `createAudio()`: Mischung, Busse, Begrenzer | ja |
| `web/sound.html` | Klangbogen: ein Knopf je Klang, Schalter für Feuer, Kessel, Musik | ja |

`createAudio(options)` liefert `update(view)`, `resume()`, `setVolume()`.
`main.ts` ruft `update` nach jedem gemalten Bild auf. Der mit `at=`
vorgerechnete Teil bleibt deshalb stumm.

## Schichten

1. **Grundstimmung:** Kaminknistern (Schleife 11 s), tiefer Raumton (6 s),
   Kessel (7 s). Die Längen sind teilerfremd, das Muster wiederholt sich erst
   nach Minuten. `hall.idle` senkt Feuer und Musik; bei `paused` und `offline`
   bleibt nur ganz leises Knistern.
2. **Arbeit:** Der Klang fällt auf das Bild der Arbeitsanimation, in dem die
   Handlung passiert (Hammer bei Phase 0,5). Zuordnung in `WORK_RULES`:
   Hammer, Schwert, Seite (Buch, Lupe), Feder, Kristall (Fernrohr), Blubb
   (Flasche), Klimpern (Schlüssel), Rumms (Kiste, Paket). Lage im Stereobild
   nach x, Tonhöhe und Lautstärke leicht gestreut.
3. **Ereignisse:** Fanfare, Alarmglocke, Truhe, Karren, Auftrag (Papier und
   kleiner Gong), Bote, Puff, Fehlschlag (zwei tiefe Schläge), Meldung am Pult
   (zwei helle Töne).
4. **Musik (Regel 36):** Laute (Karplus-Strong), Bass, weiche Flöte,
   Rahmentrommel und Tamburin. Phrasen zu 8 Takten im 4/4, D-dorisch oder
   G-mixolydisch, 80 bis 100 BPM, jede frisch aus dem Seed gewürfelt: in zehn
   Minuten wiederholt sich keine. Spielarten (taktweise umgeschaltet):
   `normal` (im Leerlauf Pegel 0,75), `break` (Pause: halbe Dichte, kein
   Tamburin), `closing` (nach dem Hinausgehen in 8 s ausgeblendet), `away`
   und offline (still), Boss (eigener Strom, D-phrygisch, 104 bis 116 BPM,
   Achtelpuls). Wird der Dämon erschlagen, ersetzt ein kurzer Siegesakkord die
   Fanfare des grünen CI. 4 s Einblenden nach Start und nach jeder Stille.
   Ducking: Ereignisklänge drücken die Musik um 6 dB (1 s halten, 0,5 s
   freigeben), Arbeitsklänge um 2 dB.

Dichte: höchstens 3,5 Arbeitsklänge je Sekunde (Eimer mit 2 Marken). Hammer
und Schwert dürfen ihn um eine Marke überziehen, damit ihr Takt nicht
ausfällt; alle anderen nehmen, was übrig ist. Je Klang gilt zusätzlich ein
Mindestabstand (`gap`), je Ereignis `EVENT_GAP` (30 Auftritte in zwei Sekunden
geben höchstens neun Puffs).

## Mischung

Busse: Grundstimmung, Arbeit, Ereignisse → `sfx`; Musik → `music`; beide →
Master → Kompressor (−14 dB, 6:1) → weicher Begrenzer (linear bis −4,4 dBFS,
nie über −1 dBFS). Arbeit, Ereignisse und Musik speisen einen kleinen
Hallraum. Pegel stehen in `MIX` (`index.ts`), der Abgleich der Einzelklänge in
`trim` (`voices.ts`).

Gemessen am 2026-12-02 (44,1 kHz, `OfflineAudioContext`; Spitzen sind Sample-Spitzen; Musik seit Regel 36, `MIX.music` 0,0193, frühere Werte mit der alten Musik standen bei −21,8 und −20,9):

| Was | Lautheit | Spitze |
|---|---|---|
| Gesamtmischung, Demo 60 s (Seed 1 ab 140 s) | −22,4 LUFS | −4,1 dBFS |
| Gesamtmischung, Demo 60 s (Seed 3 ab 330 s, mit Ansturm) | −22,2 LUFS | −0,8 dBFS |
| nur Geräusche (`music=0`, Seed 1) | −22,6 LUFS | −4,1 dBFS |
| Musikbett allein, 60 s `normal` (mit 4 s Einblenden) | −34,0 LUFS (ab 10 s −33,9) | −17,2 dBFS |
| Musikbett allein, `break` / Boss | −37,2 / −32,5 LUFS | −21,4 / −17,2 dBFS |
| Feuer allein: aktiv / Leerlauf / Pause | −27,7 / −30,9 / −46,3 LUFS | −7,6 dB |
| Kessel allein, volle Küche | −27,6 LUFS | −11,5 dB |
| Ereignisse (Fanfare, Glocke, Truhe, Karren, Auftrag) | | −4,4 bis −5,5 dB |
| Arbeitsklänge | | −6,7 (Hammer) bis −12,9 dB (Feder) |

Das Ziel von etwa −16 LUFS ist bewusst nicht erreicht: Eine ruhige
Grundstimmung mit Luft für Fanfare und Glocke landet bei rund −21 LUFS. Für
den Stream die Browserquelle in OBS um 4 bis 5 dB anheben (mit Limiter) oder
`MIX.master` erhöhen; dann drückt der Begrenzer die Ereignisse.

## Parameter der Szene

- `sound=off`: kein Ton, es wird kein AudioContext angelegt.
- `music=<0..1>`: Lautstärke der Musik, `0` schaltet sie ab.
- `sfx=<0..1>`: Lautstärke von Feuer, Arbeit und Ereignissen.

Ein Browser hält den Ton an, bis die Seite eine Geste bekommt (Klick, Taste);
dann setzt `resume()` ihn fort. Die Browserquelle von OBS spielt sofort. Im
Bild gibt es keinen Hinweis darauf. Solange der Ton wartet, wird nichts
vorgemerkt, es gibt also keinen Schwall beim Start.

## Prüfen

Niemand im Team der Agents kann hören; geprüft wird durch Messen.

1. `node node_modules/vite/bin/vite.js --config web/vite.config.ts` und
   `sound.html` öffnen: Klangbogen zum Anhören.
2. Rendern zu WAV (Download): `sound.html?render=sounds` (alle Einzelklänge im
   Abstand von 5 s, Reihenfolge wie die Knöpfe), `render=beds`,
   `render=music&seconds=60&variant=normal|break|boss`,
   `render=mix&seconds=60&at=140`, `render=probe` (40 s zum Anhören, am Ende
   Dämon und Bossmusik), dazu `seed`,
   `music`, `sfx`.
3. Messen: `ffmpeg -i mix.wav -af ebur128=peak=true -f null -` (Lautheit,
   Spitze), `-af volumedetect` je Ausschnitt (`-ss`, `-t`),
   `-af silencedetect=noise=-55dB:d=1.5` für die Pausen der Musik,
   `-ac 1 -lavfi showspectrumpic=scale=sqrt:fscale=log` für ein Bild.
4. Logik ohne Ton: `npx vitest run tests/web/audio.test.ts`.

Geprüft: kein Clipping, jeder Einzelklang beginnt und endet bei null, Klänge
im Spektrogramm unterscheidbar, Musik mit Pausen, Echtzeitweg im Browser
(Aufnahme mit `MediaRecorder` ohne Aussetzer). Nicht prüfbar: ob es gefällt.

Hinweis für Aufnahmen mit Playwright: Downloads liegen bis zum Schließen des
Browsers in `/tmp`; nach jeder Reihe den Browser schließen.
