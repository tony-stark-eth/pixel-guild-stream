import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SessionRegistry } from "../../src/config/sessions.ts";
import { listSessions } from "../../src/config/discover.ts";
import type { ResolvedProject } from "../../src/ports.ts";
import { tmp, U1, U2 } from "./helpers.ts";

const rp = (slug: string, sessions: ResolvedProject["sessions"]): ResolvedProject => ({
  id: "p", path: "/x", slug, repo: null, label: "p", theme: "forge", detail: "abstract", sessions, goals: [],
});

describe("SessionRegistry", () => {
  it("tagged needs show; hidden wins over everything", () => {
    const r = new SessionRegistry(tmp());
    expect(r.isAllowed(rp("s", "tagged"), U1)).toBe(false);
    r.show(U1);
    expect(r.isAllowed(rp("s", "tagged"), U1)).toBe(true);
    r.hide(U1);
    expect(r.isAllowed(rp("s", "tagged"), U1)).toBe(false);
    expect(r.isAllowed(rp("s", "all"), U1)).toBe(false);
    expect(r.isAllowed(rp("s", [U1]), U1)).toBe(false);
  });
  it("all and list policies", () => {
    const r = new SessionRegistry(tmp());
    expect(r.isAllowed(rp("s", "all"), U2)).toBe(true);
    expect(r.isAllowed(rp("s", [U1]), U1)).toBe(true);
    expect(r.isAllowed(rp("s", [U1]), U2)).toBe(false);
  });
  it("rejects non-UUIDs", () => {
    const r = new SessionRegistry(tmp());
    expect(() => r.show("nope")).toThrow(/UUID/);
    expect(r.isAllowed(rp("s", "all"), "../etc")).toBe(false);
  });
  it("follows changes made by another instance", () => {
    const d = tmp();
    const a = new SessionRegistry(d);
    const b = new SessionRegistry(d);
    expect(a.isAllowed(rp("s", "tagged"), U1)).toBe(false);
    b.show(U1);
    const f = path.join(d, "shown.json");
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(f, t, t);
    expect(a.isAllowed(rp("s", "tagged"), U1)).toBe(true);
    expect(a.list().shown).toEqual([U1]);
  });
});

describe("listSessions", () => {
  it("lists only the exact slug directory, never a prefix sibling", () => {
    const root = tmp();
    const a = path.join(root, "-tmp-x-Projects");
    const b = path.join(root, "-tmp-x-Projects-steuer");
    fs.mkdirSync(a);
    fs.mkdirSync(b);
    fs.writeFileSync(path.join(a, `${U1}.jsonl`), "abc");
    fs.writeFileSync(path.join(a, "notes.txt"), "x");
    fs.writeFileSync(path.join(b, `${U2}.jsonl`), "secret");
    const res = listSessions(root, [rp("-tmp-x-Projects", "tagged")]);
    const ids = res.get("p")!.map((s) => s.sessionId);
    expect(ids).toEqual([U1]);
    expect(res.get("p")![0]!.size).toBe(3);
  });
  it("returns empty for a missing directory", () => {
    expect(listSessions(tmp(), [rp("nope", "tagged")]).get("p")).toEqual([]);
  });
});
