/**
 * Renders the herald's lines (web/src/audio/lines.ts) with ElevenLabs text-to-speech into
 * web/public/voice/<id>-<n>.mp3. Existing files are skipped (free tier: save characters).
 *
 *   node --experimental-strip-types scripts/voice-render.ts [--voice <id>] [--dry]
 *
 * The key comes from `.env.voice` (ELEVENLABS_API_KEY=...) or the environment. It is held in one
 * variable, sent only as the xi-api-key header, and never printed, logged or put in an error message.
 */
import fs from "node:fs";
import path from "node:path";
import { HERALD_IDS, LINES, VOICE_ID, fileOf } from "../web/src/audio/lines.ts";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "web", "public", "voice");

function readKey(): string | null {
  if (process.env["ELEVENLABS_API_KEY"]) return process.env["ELEVENLABS_API_KEY"];
  try {
    for (const raw of fs.readFileSync(path.join(root, ".env.voice"), "utf8").split("\n")) {
      const m = /^\s*(?:export\s+)?ELEVENLABS_API_KEY\s*=\s*(.*?)\s*$/.exec(raw);
      if (m) return (m[1] as string).replace(/^(["'])(.*)\1$/, "$2");
    }
  } catch {
    // no file
  }
  return null;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const vi = args.indexOf("--voice");
  const voice = (vi >= 0 ? args[vi + 1] : undefined) ?? process.env["ELEVENLABS_VOICE_ID"] ?? VOICE_ID;
  if (!/^[A-Za-z0-9]{10,40}$/.test(voice)) {
    console.error("voice id looks wrong");
    return 2;
  }
  const key = readKey();
  if (!key && !dry) {
    console.error("no ELEVENLABS_API_KEY in .env.voice or the environment");
    return 2;
  }
  fs.mkdirSync(outDir, { recursive: true });
  let made = 0;
  let skipped = 0;
  let failed = 0;
  for (const id of HERALD_IDS) {
    for (const n of [0, 1] as const) {
      const file = path.join(outDir, fileOf(id, n));
      if (fs.existsSync(file) && fs.statSync(file).size > 0) {
        skipped++;
        continue;
      }
      if (dry) {
        console.log(`would render ${fileOf(id, n)}: ${LINES[id][n]}`);
        continue;
      }
      let res: Response;
      try {
        res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
          method: "POST",
          headers: { "xi-api-key": key as string, "content-type": "application/json", accept: "audio/mpeg" },
          body: JSON.stringify({
            text: LINES[id][n],
            model_id: "eleven_multilingual_v2",
            voice_settings: { stability: 0.35, similarity_boost: 0.75, style: 0.45 },
          }),
        });
      } catch {
        console.error(`${fileOf(id, n)}: network error`);
        failed++;
        continue;
      }
      if (!res.ok) {
        // the status only: the answer body may echo request details
        console.error(`${fileOf(id, n)}: HTTP ${res.status}`);
        failed++;
        continue;
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length === 0) {
        console.error(`${fileOf(id, n)}: empty answer`);
        failed++;
        continue;
      }
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, file);
      console.log(`${fileOf(id, n)}: ${bytes.length} bytes`);
      made++;
    }
  }
  console.log(`done: ${made} rendered, ${skipped} already there, ${failed} failed`);
  return failed > 0 ? 1 : 0;
}

process.exit(await main());
