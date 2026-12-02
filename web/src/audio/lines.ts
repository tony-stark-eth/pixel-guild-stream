/**
 * The herald's lines (rule 39). Fixed English sentences, two variants per occasion, at most
 * about eight words, fantasy tone. No names, no file names, no free text: the herald only ever
 * says what is written here. `scripts/voice-render.ts` turns every line into an mp3 under
 * `web/public/voice/<id>-<n>.mp3` (n counts from 1) once; the renderer plays them.
 */
export const HERALD_IDS = [
  "ritual.start",
  "ritual.green",
  "ritual.broken",
  "demon.slain",
  "legendary",
  "pr.merged",
  "raid.complete",
  "doors.open",
  "doors.close",
] as const;
export type HeraldId = (typeof HERALD_IDS)[number];

export const LINES: Record<HeraldId, readonly [string, string]> = {
  "ritual.start": ["The circle is drawn. Will the spell hold?", "The ritual begins. Hold your breath!"],
  "ritual.green": ["The spell holds! Victory!", "The runes blaze bright. It holds!"],
  "ritual.broken": ["The circle breaks!", "The spell is broken! Beware!"],
  "demon.slain": ["The demon is slain!", "The bug demon falls! Glory!"],
  "legendary": ["A legendary treasure is found!", "Behold! A legendary treasure!"],
  "pr.merged": ["Quest complete!", "Another quest is done!"],
  "raid.complete": ["The daily raid is complete!", "The raid is won! Well fought!"],
  "doors.open": ["The guild hall doors are open!", "Hear ye! The guild opens its doors!"],
  "doors.close": ["The guild closes its doors. Rest well!", "The doors are shut. Until tomorrow!"],
};

/** ElevenLabs voice "Bill". The renderer script takes `--voice <id>` or `ELEVENLABS_VOICE_ID` instead, if given. */
export const VOICE_ID = "pqHfZKP75CvOlQylNhV4";

/** File name (without directory) of variant `n` (0 or 1) of an occasion. */
export const fileOf = (id: HeraldId, n: number): string => `${id}-${n + 1}.mp3`;
