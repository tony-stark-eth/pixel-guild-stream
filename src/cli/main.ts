#!/usr/bin/env node
import { parseArgs } from "node:util";
import { loadConfig } from "../config/load.ts";
import { localDay } from "../history/history.ts";
import { runClip } from "./clip.ts";
import * as c from "./commands.ts";
import * as live from "./live.ts";

const USAGE = `usage: ccstream [--config <file>] <command>
commands: sessions | show <id> | hide <id> | status | stats [hours] | history [date] | pause | closing | resume | panic | compose | check
          run | tail [--from-start] [--json] [--delay <s>] | record <file> [--from-start]
          replay <file> [--speed <n>] [--max-gap <s>] [--delay <s>]
          clip --at <ISO time> [--before <s>] [--after <s>] [--out <file.mp4>] | clip --list [date]`;

export function main(argv: string[]): number | Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { config: { type: "string", default: "./stream.config.yaml" }, help: { type: "boolean", short: "h" }, "from-start": { type: "boolean" }, json: { type: "boolean" }, delay: { type: "string" }, speed: { type: "string" }, "max-gap": { type: "string" }, at: { type: "string" }, before: { type: "string" }, after: { type: "string" }, out: { type: "string" }, list: { type: "boolean" } } });
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
  const { values, positionals } = parsed;
  const [cmd, arg] = positionals;
  const file = values.config ?? "./stream.config.yaml";
  if (values.help || !cmd) {
    console.log(USAGE);
    return cmd ? 0 : 1;
  }
  if (cmd === "clip") {
    return (async () => {
      try {
        const l = loadConfig(file);
        return await runClip(
          l,
          {
            ...(values.at !== undefined ? { at: values.at } : {}),
            ...(values.before !== undefined ? { before: values.before } : {}),
            ...(values.after !== undefined ? { after: values.after } : {}),
            ...(values.out !== undefined ? { out: values.out } : {}),
            ...(values.list ? { list: true } : {}),
            ...(arg !== undefined ? { day: arg } : {}),
          },
          (line) => console.log(line),
        );
      } catch (e) {
        console.error(`error: ${(e as Error).message}`);
        return 1;
      }
    })();
  }
  if (["run", "tail", "record", "replay"].includes(cmd)) {
    return (async () => {
      try {
        const l = loadConfig(file);
        const num = (v: string | undefined, name: string): number | undefined => {
          if (v === undefined) return undefined;
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a non-negative number`);
          return n;
        };
        const opts: live.LiveOptions = {
          fromStart: values["from-start"] === true,
          json: values.json === true,
          speed: num(values.speed, "--speed") ?? 1,
          ...(num(values.delay, "--delay") !== undefined ? { delay: num(values.delay, "--delay") as number } : {}),
          ...(num(values["max-gap"], "--max-gap") !== undefined ? { maxGap: num(values["max-gap"], "--max-gap") as number } : {}),
          ...(arg !== undefined ? { file: arg } : {}),
        };
        if (cmd === "run") return await live.runRun(l, opts);
        if (cmd === "tail") return await live.runTail(l, opts, (line) => console.log(line));
        if (cmd === "record") return await live.runRecord(l, opts);
        return await live.runReplay(l, opts);
      } catch (e) {
        console.error(`error: ${(e as Error).message}`);
        return 1;
      }
    })();
  }
  try {
    if (cmd === "check") {
      console.log(c.checkText(file));
      return 0;
    }
    const l = loadConfig(file);
    switch (cmd) {
      case "sessions":
        console.log(c.sessionsTable(l));
        return 0;
      case "show":
      case "hide": {
        if (!arg) throw new Error(`${cmd} needs a session id`);
        const id = cmd === "show" ? c.showSession(l, arg) : c.hideSession(l, arg);
        console.log(`${cmd === "show" ? "shown" : "hidden"}: ${id}`);
        return 0;
      }
      case "status":
        console.log(c.statusText(l.stateDir));
        return 0;
      case "history": {
        const day = arg ?? localDay(Date.now());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("history needs a date like 2026-12-02");
        console.log(c.historyText(l.stateDir, day));
        return 0;
      }
      case "stats": {
        const hours = arg === undefined ? 24 : Number(arg);
        if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 90) throw new Error("stats needs a number of hours (1..2160)");
        console.log(c.statsText(l.stateDir, hours));
        return 0;
      }
      case "pause":
        c.pause(l.stateDir);
        console.log("paused");
        return 0;
      case "closing":
        c.closing(l.stateDir);
        console.log("closing: paused");
        return 0;
      case "resume":
        c.resume(l.stateDir);
        console.log("resumed");
        return 0;
      case "panic":
        c.panic(l.stateDir);
        console.log("panic: paused");
        return 0;
      case "compose":
        process.stdout.write(c.composeText(l, file));
        return 0;
      default:
        console.error(`unknown command: ${cmd}\n${USAGE}`);
        return 1;
    }
  } catch (e) {
    console.error(`error: ${(e as Error).message}`);
    return 1;
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
