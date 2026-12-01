import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";
import { StreamConfig } from "./schema.ts";
import { slugForPath } from "./slug.ts";
import type { ResolvedProject } from "../ports.ts";

export interface LoadedConfig {
  config: StreamConfig;
  projects: ResolvedProject[];
  transcriptsDir: string;
  stateDir: string;
  /** Directory of the config file; default home of `chat.env_file`. */
  configDir: string;
}

export function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** True when `child` equals `parent` or lies below it, on path-segment boundaries. */
export function isWithin(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel)) || false;
}

function realOrResolved(p: string, inContainer: boolean): string {
  const abs = path.resolve(expandHome(p));
  if (inContainer) return abs;
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}

export function loadConfig(file: string): LoadedConfig {
  const absFile = path.resolve(file);
  let text: string;
  try {
    text = fs.readFileSync(absFile, "utf8");
  } catch (e) {
    throw new Error(`cannot read config ${absFile}: ${(e as Error).message}`);
  }
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (e) {
    throw new Error(`invalid YAML in ${absFile}: ${(e as Error).message}`);
  }
  const parsed = StreamConfig.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new Error(`invalid config ${absFile}: ${msg}`);
  }
  const config = parsed.data;
  const inContainer = process.env["CCSTREAM_IN_CONTAINER"] === "1";
  if (config.listen.host === "0.0.0.0" && !inContainer) {
    throw new Error("listen.host 0.0.0.0 is only allowed inside the container (CCSTREAM_IN_CONTAINER=1)");
  }
  const configDir = path.dirname(absFile);
  const never = config.never.map((n) => realOrResolved(n, inContainer));
  const neverExact = config.never_exact.map((n) => realOrResolved(n, inContainer));

  const projects: ResolvedProject[] = [];
  for (const p of config.projects) {
    const normalised = path.resolve(expandHome(p.path));
    let real: string;
    if (inContainer) {
      // The host validated the path when it generated the compose file.
      real = normalised;
    } else {
      try {
        real = fs.realpathSync(normalised);
      } catch {
        throw new Error(`project "${p.id}": directory ${p.path} does not exist`);
      }
      if (real !== normalised) {
        throw new Error(`project "${p.id}": path ${p.path} is not canonical, use the real path ${real}`);
      }
    }
    for (const n of never) {
      if (isWithin(real, n)) throw new Error(`project "${p.id}" (${real}) lies under never entry ${n}`);
    }
    for (const n of neverExact) {
      if (real === n) throw new Error(`project "${p.id}" (${real}) equals never_exact entry ${n}`);
    }
    projects.push({
      id: p.id,
      path: real,
      slug: slugForPath(real),
      repo: p.repo ?? null,
      label: p.label,
      ...(p.short === undefined ? {} : { short: p.short }),
      theme: p.theme,
      detail: p.detail,
      sessions: p.sessions,
      goals: p.goals,
    });
  }
  for (let i = 0; i < projects.length; i++) {
    for (let j = i + 1; j < projects.length; j++) {
      const a = projects[i]!;
      const b = projects[j]!;
      if (a.id === b.id) throw new Error(`duplicate project id "${a.id}"`);
      if (a.path === b.path) throw new Error(`projects "${a.id}" and "${b.id}" share the path ${a.path}`);
      if (a.slug === b.slug) throw new Error(`projects "${a.id}" and "${b.id}" share the slug ${a.slug}`);
      if (isWithin(a.path, b.path)) throw new Error(`project "${a.id}" lies inside project "${b.id}"`);
      if (isWithin(b.path, a.path)) throw new Error(`project "${b.id}" lies inside project "${a.id}"`);
    }
  }
  return {
    config,
    projects,
    configDir,
    transcriptsDir:
      inContainer && process.env["CCSTREAM_TRANSCRIPTS_DIR"]
        ? path.resolve(process.env["CCSTREAM_TRANSCRIPTS_DIR"])
        : path.resolve(expandHome(config.transcripts_dir)),
    // Relative state_dir is relative to the config file, not the cwd.
    stateDir:
      inContainer && process.env["CCSTREAM_STATE_DIR"]
        ? path.resolve(process.env["CCSTREAM_STATE_DIR"])
        : path.resolve(configDir, expandHome(config.state_dir)),
  };
}
