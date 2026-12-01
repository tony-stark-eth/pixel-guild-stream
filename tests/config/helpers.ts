import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify } from "yaml";

export function tmp(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ccs-")));
}

export function writeConfig(dir: string, cfg: Record<string, unknown>): string {
  const f = path.join(dir, "stream.config.yaml");
  fs.writeFileSync(f, stringify(cfg));
  return f;
}

export function proj(id: string, p: string, extra: Record<string, unknown> = {}) {
  return { id, path: p, label: id, theme: "forge", ...extra };
}

export const U1 = "11111111-1111-4111-8111-111111111111";
export const U2 = "11112222-2222-4222-8222-222222222222";
