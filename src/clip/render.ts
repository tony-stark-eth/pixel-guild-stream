/**
 * Renders a clip plan to an mp4 on the host: builds the clip page (web/src/clip.ts) as one
 * file:// bundle, replays the plan in a headless Chrome frame by frame, renders the sound offline
 * and encodes with ffmpeg (H.264/AAC, 1080×1920, 30 fps). Chrome, the build and ffmpeg run under
 * `nice`. Nothing touches the live stream: no port, no container.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { ClipPlan } from "./plan.ts";
import { launchChrome } from "./chrome.ts";

export interface RenderOptions {
  /** The mp4 to write; a PNG still goes next to it. */
  out: string;
  /** Scratch directory for the build, the browser profile and the WAV. */
  tmp: string;
  seed?: number;
  chrome?: string;
  ffmpeg?: string;
  nice?: number;
  log?: (line: string) => void;
}

export interface RenderResult {
  file: string;
  still: string;
  seconds: number;
  bytes: number;
}

const ROOT = path.resolve(import.meta.dirname, "../..");
const VOICE_DIR = path.join(ROOT, "web/public/voice");
const FPS = 30;

/** Runs a command; resolves with its stderr. */
function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: ROOT, env, stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d: Buffer) => (err += d.toString()));
    p.on("error", reject);
    p.on("exit", (code) => (code === 0 ? resolve(err) : reject(new Error(`${path.basename(cmd)} failed (${code}): ${err.trim().slice(-500)}`))));
  });
}

/**
 * Short-video loudness: −14 LUFS integrated, true peak at most −1 dBTP after AAC. A gain, then a
 * limiter at 4× oversampling (close to true peak) set to −3.1 dBFS, which leaves room for the AAC
 * overshoot (about 1.5 dB measured). ffmpeg's loudnorm misses the target here (fanfare peaks).
 */
export const LOUDNESS = { I: -14, LIMIT: 0.7, TOLERANCE: 0.2 } as const;

export function loudnessChain(gainDb: number): string {
  return `volume=${gainDb.toFixed(2)}dB,aresample=192000,alimiter=limit=${LOUDNESS.LIMIT}:attack=1:release=60:level=disabled,aresample=48000`;
}

/** Integrated loudness from the summary of ffmpeg's ebur128 filter. */
export function integratedOf(stderr: string): number {
  const all = [...stderr.matchAll(/^\s+I:\s+(-?[\d.]+) LUFS/gm)];
  const v = Number(all.at(-1)?.[1]);
  if (!Number.isFinite(v)) throw new Error("ebur128: no integrated loudness");
  return v;
}

async function normalise(ffmpeg: string, nice: number, input: string, output: string): Promise<number> {
  const ff = (args: string[]): Promise<string> => run("nice", ["-n", String(nice), ffmpeg, "-hide_banner", "-nostats", ...args]);
  const measure = async (file: string): Promise<number> => integratedOf(await ff(["-i", file, "-af", "ebur128", "-f", "null", "-"]));
  let gain = LOUDNESS.I - (await measure(input));
  let got = NaN;
  // The limiter takes more off the louder it gets, so correct a few times, a little more than the error.
  for (let pass = 0; pass < 5; pass++) {
    await ff(["-y", "-i", input, "-af", loudnessChain(gain), output]);
    got = await measure(output);
    if (Math.abs(got - LOUDNESS.I) <= LOUDNESS.TOLERANCE) break;
    gain += (LOUDNESS.I - got) * 1.5;
  }
  return got;
}

function voiceFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  let names: string[] = [];
  try {
    names = fs.readdirSync(VOICE_DIR);
  } catch {
    return out;
  }
  for (const n of names) if (/^[a-z.]+-\d\.mp3$/.test(n)) out[n] = fs.readFileSync(path.join(VOICE_DIR, n)).toString("base64");
  return out;
}

/** Index of the frame to keep as a still: a second after the outcome, else the middle. */
export function stillFrame(frames: number, outcomeSeconds: number | null): number {
  const i = outcomeSeconds === null ? Math.floor(frames / 2) : Math.round((outcomeSeconds + 1.2) * FPS);
  return Math.max(0, Math.min(frames - 1, i));
}

export async function renderClip(plan: ClipPlan, o: RenderOptions): Promise<RenderResult> {
  const log = o.log ?? (() => {});
  const nice = o.nice ?? 15;
  const build = path.join(o.tmp, "page");
  fs.mkdirSync(build, { recursive: true });
  fs.mkdirSync(path.dirname(o.out), { recursive: true });

  log("building the clip page");
  await run("nice", ["-n", String(nice), process.execPath, "node_modules/vite/bin/vite.js", "build", "--config", "web/tools/shot.config.mjs"], {
    ...process.env,
    SHOT_ENTRY: "clip",
    SHOT_OUT: build,
  });
  const html = path.join(build, "clip.html");
  fs.writeFileSync(
    html,
    `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="build/page.css"><title>loading</title>
<style>html,body{margin:0;background:#0c0910}</style></head><body><script src="build/page.js"></script></body></html>\n`,
  );

  const browser = launchChrome({ bin: o.chrome ?? "google-chrome", userDataDir: path.join(o.tmp, "chrome"), nice });
  const wav = path.join(o.tmp, "sound.wav");
  const still = o.out.replace(/\.mp4$/, "") + ".png";
  try {
    const page = await browser.open(`file://${html}`, "clip-ready");
    const spec = { ...plan, seed: o.seed ?? 1, voice: voiceFiles() };
    const frames = await page.evaluate<number>(`ccclip.load(${JSON.stringify(spec)})`);
    log(`${frames} frames (${(frames / FPS).toFixed(1)} s); rendering the sound`);
    const b64 = await page.evaluate<string>("ccclip.audio()");
    fs.writeFileSync(wav, Buffer.from(b64, "base64"));
    const loud = path.join(o.tmp, "sound-14.wav");
    log(`sound at ${(await normalise(o.ffmpeg ?? "ffmpeg", nice, wav, loud)).toFixed(1)} LUFS`);
    const outcome = await page.evaluate<number | null>("ccclip.outcomeSeconds()");
    const keep = stillFrame(frames, outcome);

    const ff = spawn(
      "nice",
      [
        "-n", String(nice), o.ffmpeg ?? "ffmpeg", "-y", "-loglevel", "error",
        "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-",
        "-i", loud,
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", String(FPS),
        "-c:a", "aac", "-b:a", "160k", "-ar", "48000",
        "-shortest", "-movflags", "+faststart", o.out,
      ],
      { stdio: ["pipe", "ignore", "pipe"] },
    );
    let ffErr = "";
    ff.stderr.on("data", (d: Buffer) => (ffErr += d.toString()));
    const done = new Promise<void>((resolve, reject) => {
      ff.on("error", reject);
      ff.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${ffErr.trim().slice(-500)}`))));
    });
    const started = Date.now();
    for (let i = 0; i < frames; i++) {
      const url = await page.evaluate<string | null>("ccclip.frame()");
      if (!url) break;
      const png = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
      if (i === keep) fs.writeFileSync(still, png);
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
      if (i % 150 === 149) log(`frame ${i + 1}/${frames} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
    }
    ff.stdin.end();
    await done;
    return { file: o.out, still, seconds: frames / FPS, bytes: fs.statSync(o.out).size };
  } finally {
    await browser.close();
  }
}
