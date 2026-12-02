import { describe, expect, it } from "vitest";
import { GithubPoller } from "../../src/github/poller.ts";
import type { StreamEvent } from "../../src/events.ts";

type Handler = (url: string, init: RequestInit) => { status?: number; body?: unknown; headers?: Record<string, string> } | "throw";

function setup(routes: Record<string, Handler>, opts: { token?: string; time?: { t: number } } = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const time = opts.time ?? { t: 1_000_000 };
  const fakeFetch = (async (input: string, init: RequestInit = {}) => {
    const path = input.replace("https://api.github.com", "");
    calls.push({ url: path, headers: (init.headers ?? {}) as Record<string, string> });
    const key = Object.keys(routes).find((k) => path.startsWith(k));
    const r = key ? routes[key]!(path, init) : { status: 404 };
    if (r === "throw") throw new Error("network");
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status ?? 200,
      headers: r.headers ?? {},
    });
  }) as unknown as typeof fetch;
  const anomalies: string[] = [];
  const warns: string[] = [];
  const poller = new GithubPoller({
    projects: [{ id: "demo", repo: "o/r" }, { id: "none", repo: null }],
    pollSeconds: 60,
    token: opts.token,
    fetch: fakeFetch,
    now: () => time.t,
    raise: (r) => anomalies.push(r),
    warn: (l) => warns.push(l),
  });
  const events: StreamEvent[] = [];
  return { poller, events, calls, time, emit: (e: StreamEvent) => events.push(e), anomalies, warns };
}


function world() {
  const w = {
    repo: { status: 200, body: { private: false, default_branch: "main" } } as { status: number; body: unknown },
    tree: { tree: [{ type: "blob", path: "src/a.ts" }, { type: "tree", path: "src" }], truncated: false } as unknown,
    prs: [] as unknown[],
    prDetail: { additions: 10, deletions: 2, changed_files: 3 },
    commits: [{ sha: "a1" }] as unknown[],
    runs: [] as unknown[],
    jobs: [] as unknown[],
  };
  const routes: Record<string, Handler> = {
    "/repos/o/r/git/trees": () => ({ body: w.tree }),
    "/repos/o/r/pulls?": () => ({ body: w.prs }),
    "/repos/o/r/pulls/": () => ({ body: w.prDetail }),
    "/repos/o/r/commits": () => ({ body: w.commits }),
    "/repos/o/r/actions/runs/": () => ({ body: { jobs: w.jobs } }),
    "/repos/o/r/actions/runs": () => ({ body: { workflow_runs: w.runs } }),
    "/repos/o/r": () => w.repo,
  };
  return { w, routes };
}

describe("GithubPoller", () => {
  it("emits nothing on the first poll and exposes tracked files", async () => {
    const { w, routes } = world();
    w.prs = [{ number: 1, state: "open", title: "x", merged_at: null }];
    w.runs = [{ id: 5, status: "completed", conclusion: "success", head_branch: "main", updated_at: new Date(1_000_000).toISOString() }];
    const s = setup(routes);
    await s.poller.start(s.emit);
    s.poller.stop();
    expect(s.events).toEqual([]);
    expect([...s.poller.get("demo")!]).toEqual(["src/a.ts"]);
    expect(s.poller.get("none")).toBeNull();
    expect(s.poller.get("unknown")).toBeNull();
  });

  it("disables private and missing repos permanently", async () => {
    for (const repo of [{ status: 200, body: { private: true, default_branch: "main" } }, { status: 404, body: null }]) {
      const { w, routes } = world();
      w.repo = repo;
      const s = setup(routes);
      await s.poller.start(s.emit);
      await s.poller.pollOnce();
      s.poller.stop();
      expect(s.poller.get("demo")).toBeNull();
      expect(s.calls.filter((c) => c.url === "/repos/o/r")).toHaveLength(1);
      expect(s.calls.some((c) => c.url.includes("/pulls"))).toBe(false);
    }
  });

  it("emits pr.opened, pr.merged with size, commit.pushed and ci.finished", async () => {
    const { w, routes } = world();
    w.prs = [{ number: 1, state: "open", title: "old", merged_at: null }];
    const s = setup(routes);
    s.time.t = new Date(2026, 0, 5, 12, 0).getTime(); // by day: rule 42 marks only commits at night
    await s.poller.start(s.emit);
    s.time.t += 5000;

    w.prs = [
      { number: 2, state: "open", title: "New thing", merged_at: null },
      { number: 1, state: "closed", title: "old", merged_at: new Date(s.time.t).toISOString() },
    ];
    w.commits = [{ sha: "c3" }, { sha: "b2" }, { sha: "a1" }];
    w.tree = { tree: [{ type: "blob", path: "new.ts" }], truncated: true };
    w.runs = [
      { id: 9, status: "completed", conclusion: "failure", head_branch: "feat/x", pull_requests: [{ number: 2 }], updated_at: new Date(s.time.t).toISOString() },
      { id: 10, status: "completed", conclusion: "cancelled", head_branch: "main", updated_at: new Date(s.time.t).toISOString() },
    ];
    await s.poller.pollOnce();
    s.poller.stop();

    expect(s.events).toEqual([
      { type: "pr.merged", ts: s.time.t, project: "demo", number: 1, title: "old", additions: 10, deletions: 2, files: 3 },
      { type: "pr.opened", ts: s.time.t, project: "demo", number: 2, title: "New thing" },
      { type: "commit.pushed", ts: s.time.t, project: "demo", count: 2, branch: "main" },
      { type: "ci.finished", ts: s.time.t, project: "demo", run: 9, ok: false, branch: "feat/x", pr: 2 },
    ]);
    expect([...s.poller.get("demo")!]).toEqual(["new.ts"]);
  });

  it("does not repeat events on the next poll", async () => {
    const { w, routes } = world();
    const s = setup(routes);
    await s.poller.start(s.emit);
    w.prs = [{ number: 2, state: "open", title: "t", merged_at: null }];
    await s.poller.pollOnce();
    await s.poller.pollOnce();
    expect(s.events).toHaveLength(1);
    s.poller.stop();
  });

  it("emits ci.finished for a run that was in progress at baseline", async () => {
    const { w, routes } = world();
    w.runs = [{ id: 7, status: "in_progress", conclusion: null, head_branch: "main" }];
    const s = setup(routes);
    await s.poller.start(s.emit);
    w.runs = [{ id: 7, status: "completed", conclusion: "success", head_branch: "main" }];
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.events).toEqual([{ type: "ci.finished", ts: s.time.t, project: "demo", run: 7, ok: true, branch: "main" }]);
  });

  it("ritual: ci.started for a new run, ci.progress only when done changes, never on the first poll", async () => {
    const { w, routes } = world();
    w.runs = [{ id: 3, status: "in_progress", conclusion: null, head_branch: "main", updated_at: new Date(1_000_000).toISOString() }];
    const s = setup(routes);
    await s.poller.start(s.emit);
    expect(s.events).toEqual([]);
    expect(s.calls.some((c) => c.url.includes("/jobs"))).toBe(false);
    // a new run appears, already running with 1 of 3 jobs finished
    w.runs = [{ id: 9, status: "in_progress", conclusion: null, head_branch: "feat/x", updated_at: new Date(s.time.t + 5).toISOString(), pull_requests: [{ number: 4 }] }, ...w.runs];
    w.jobs = [{ status: "completed" }, { status: "in_progress" }, { status: "queued" }];
    s.time.t += 10;
    await s.poller.pollOnce();
    expect(s.events).toEqual([
      { type: "ci.started", ts: s.time.t, project: "demo", run: 9, total: 3, branch: "feat/x", pr: 4 },
      { type: "ci.progress", ts: s.time.t, project: "demo", run: 9, done: 1, total: 3 },
    ]);
    // same count: nothing; one more finished: progress
    s.events.length = 0;
    w.runs = w.runs.map((r) => ({ ...(r as object), updated_at: new Date(s.time.t + 1).toISOString() }));
    s.time.t += 10;
    await s.poller.pollOnce();
    expect(s.events).toEqual([]);
    w.jobs = [{ status: "completed" }, { status: "completed" }, { status: "queued" }];
    s.time.t += 10;
    await s.poller.pollOnce();
    expect(s.events).toEqual([{ type: "ci.progress", ts: s.time.t, project: "demo", run: 9, done: 2, total: 3 }]);
    // the baseline run never produced progress, and it asks the jobs of the new run only
    expect(s.calls.filter((c) => c.url.includes("/runs/3/jobs"))).toHaveLength(0);
    s.events.length = 0;
    w.runs = [{ id: 9, status: "completed", conclusion: "failure", head_branch: "feat/x", pull_requests: [{ number: 4 }] }, ...w.runs.slice(1)];
    s.time.t += 10;
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.events).toEqual([{ type: "ci.finished", ts: s.time.t, project: "demo", run: 9, ok: false, branch: "feat/x", pr: 4 }]);
  });

  it("ritual: a queued run starts without total and gets progress once its jobs exist", async () => {
    const { w, routes } = world();
    const s = setup(routes);
    await s.poller.start(s.emit);
    w.runs = [{ id: 2, status: "queued", conclusion: null, head_branch: "main", updated_at: new Date(s.time.t + 1).toISOString() }];
    s.time.t += 10;
    await s.poller.pollOnce();
    expect(s.events).toEqual([{ type: "ci.started", ts: s.time.t, project: "demo", run: 2, branch: "main" }]);
    expect(s.calls.some((c) => c.url.includes("/jobs"))).toBe(false);
    s.events.length = 0;
    w.runs = [{ id: 2, status: "in_progress", conclusion: null, head_branch: "main", updated_at: new Date(s.time.t + 1).toISOString() }];
    w.jobs = [{ status: "in_progress" }, { status: "queued" }];
    s.time.t += 10;
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.events).toEqual([{ type: "ci.progress", ts: s.time.t, project: "demo", run: 2, done: 0, total: 2 }]);
  });

  it("ritual: a started run that ends cancelled or skipped sends ci.cancelled; a run never announced sends nothing", async () => {
    for (const conclusion of ["cancelled", "skipped"]) {
      const { w, routes } = world();
      const s = setup(routes);
      await s.poller.start(s.emit);
      w.runs = [{ id: 4, status: "queued", conclusion: null, head_branch: "main", updated_at: new Date(s.time.t + 1).toISOString() }];
      s.time.t += 10;
      await s.poller.pollOnce();
      s.events.length = 0;
      w.runs = [{ id: 4, status: "completed", conclusion, head_branch: "main" }];
      await s.poller.pollOnce();
      s.poller.stop();
      expect(s.events).toEqual([{ type: "ci.cancelled", ts: s.time.t, project: "demo", run: 4 }]);
    }
    const { w, routes } = world();
    w.runs = [{ id: 8, status: "in_progress", conclusion: null, head_branch: "main" }];
    const s = setup(routes);
    await s.poller.start(s.emit);
    w.runs = [{ id: 8, status: "completed", conclusion: "cancelled", head_branch: "main" }];
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.events).toEqual([]);
  });

  it("ritual: jobs of announced runs are asked every cycle even when the run list is unchanged, at most 3 runs", async () => {
    const { w, routes } = world();
    const body = () => ({ workflow_runs: w.runs });
    routes["/repos/o/r/actions/runs?"] = (_p, init) => {
      const h = (init.headers ?? {}) as Record<string, string>;
      return h["if-none-match"] === '"e1"' ? { status: 304 } : { body: body(), headers: { etag: '"e1"' } };
    };
    const s = setup(routes);
    await s.poller.start(s.emit);
    const at = new Date(s.time.t + 1).toISOString();
    w.runs = [1, 2, 3, 4].map((id) => ({ id, status: "in_progress", conclusion: null, head_branch: "main", updated_at: at }));
    w.jobs = [{ status: "completed" }, { status: "in_progress" }];
    s.time.t += 10;
    await s.poller.pollOnce(); // list changed: 4 runs announced
    expect(s.events.filter((e) => e.type === "ci.started")).toHaveLength(4);
    s.events.length = 0;
    s.calls.length = 0;
    await s.poller.pollOnce(); // list answers 304
    expect(s.calls.some((c) => c.url.startsWith("/repos/o/r/actions/runs?"))).toBe(true);
    // nothing changed in the jobs: nothing sent, but the jobs of the newest 3 were asked
    expect(s.events).toEqual([]);
    expect(s.calls.filter((c) => c.url.includes("/jobs"))).toHaveLength(3);
    w.jobs = [{ status: "completed" }, { status: "completed" }];
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.events.filter((e) => e.type === "ci.progress")).toHaveLength(3);
  });

  it("quest board: open PRs with a cut title, commit count and the seal of the newest CI run; closed ones are not on it", async () => {
    const { w, routes } = world();
    const long = "Add a really long passive tree search feature";
    w.prs = [
      { number: 7, state: "open", title: long, merged_at: null, updated_at: "2026-01-02T10:00:00Z" },
      { number: 6, state: "open", title: "Fix layout", merged_at: null, updated_at: "2026-01-02T09:00:00Z" },
      { number: 5, state: "closed", title: "Old", merged_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
    ];
    w.prDetail = { additions: 1, deletions: 1, changed_files: 1, commits: 3 } as typeof w.prDetail;
    w.runs = [
      { id: 2, status: "in_progress", conclusion: null, head_branch: "a", pull_requests: [{ number: 7 }], updated_at: new Date(0).toISOString() },
      { id: 1, status: "completed", conclusion: "failure", head_branch: "b", pull_requests: [{ number: 6 }], updated_at: new Date(0).toISOString() },
    ];
    const s = setup(routes);
    await s.poller.start(s.emit);
    s.poller.stop();
    const q = s.poller.quests();
    expect(q).toEqual([
      { project: "demo", number: 7, title: "Add a really long passive t…", commits: 3, ci: "running" },
      { project: "demo", number: 6, title: "Fix layout", commits: 3, ci: "red" },
    ]);
    expect(q.every((x) => [...x.title].length <= 28)).toBe(true);
    expect(s.events).toEqual([]);
  });

  it("quest board: a changed commit count of an open PR is sent as quest.commits, once, never on the first poll", async () => {
    const { w, routes } = world();
    w.prs = [{ number: 7, state: "open", title: "T", merged_at: null, updated_at: "2026-01-02T10:00:00Z" }];
    w.prDetail = { additions: 1, deletions: 1, changed_files: 1, commits: 2 } as typeof w.prDetail;
    const s = setup(routes);
    await s.poller.start(s.emit);
    await s.poller.pollOnce();
    expect(s.events).toEqual([]);
    // a push: updated_at moves and the count grows
    w.prs = [{ number: 7, state: "open", title: "T", merged_at: null, updated_at: "2026-01-02T11:00:00Z" }];
    w.prDetail = { additions: 1, deletions: 1, changed_files: 1, commits: 4 } as typeof w.prDetail;
    await s.poller.pollOnce();
    expect(s.events).toEqual([{ type: "quest.commits", ts: s.time.t, project: "demo", number: 7, commits: 4 }]);
    await s.poller.pollOnce(); // unchanged: no new question, no event
    s.poller.stop();
    expect(s.events).toHaveLength(1);
  });

  it("pr.closed: a PR closed without a merge is announced once; a merged one, a first-poll one and one never seen open are not", async () => {
    const { w, routes } = world();
    w.prs = [
      { number: 1, state: "open", title: "A", merged_at: null, updated_at: "2026-01-02T10:00:00Z" },
      { number: 2, state: "open", title: "B", merged_at: null, updated_at: "2026-01-02T09:00:00Z" },
      { number: 3, state: "closed", title: "C", merged_at: null, updated_at: "2026-01-01T10:00:00Z" },
    ];
    const s = setup(routes);
    await s.poller.start(s.emit);
    expect(s.events).toEqual([]); // the first poll sends nothing, closed #3 included
    w.prs = [
      { number: 1, state: "closed", title: "A", merged_at: null, updated_at: "2026-01-02T11:00:00Z" },
      { number: 2, state: "closed", title: "B", merged_at: "2026-01-02T11:00:00Z", updated_at: "2026-01-02T11:00:00Z" },
      { number: 4, state: "closed", title: "D", merged_at: null, updated_at: "2026-01-02T11:00:00Z" },
      { number: 3, state: "closed", title: "C", merged_at: null, updated_at: "2026-01-01T10:00:00Z" },
    ];
    await s.poller.pollOnce();
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.events.filter((e) => e.type === "pr.closed")).toEqual([{ type: "pr.closed", ts: s.time.t, project: "demo", number: 1 }]);
    expect(s.events.filter((e) => e.type === "pr.merged")).toHaveLength(1);
    expect(s.poller.quests()).toEqual([]);
  });

  it("night shift: the first commit between 23:00 and 05:00 local time is marked, once per night, and not by day", async () => {
    const local = (d: number, h: number, m = 0): number => new Date(2026, 0, d, h, m, 0).getTime();
    const cases: [number, boolean][] = [
      [local(5, 12), false], // noon
      [local(5, 22, 59), false], // just before the night
      [local(5, 23, 30), true], // the first commit of the night
      [local(5, 23, 50), false], // the same night
      [local(6, 2), false], // still the same night (it began on the 5th)
      [local(6, 4, 59), false],
      [local(6, 5), false], // morning: not a night shift
      [local(6, 23, 5), true], // the next night
      [local(7, 3), false],
      [local(7, 23, 59), true], // and the one after
    ];
    const { w, routes } = world();
    const s = setup(routes);
    await s.poller.start(s.emit);
    for (const [time, expected] of cases) {
      s.time.t = time;
      w.commits = [{ sha: `sha-${time}` }, ...(w.commits as unknown[])];
      s.events.length = 0;
      await s.poller.pollOnce();
      const e = s.events.find((x) => x.type === "commit.pushed");
      expect(e, String(new Date(time))).toBeDefined();
      expect(Boolean(e && "night" in e && e.night), String(new Date(time))).toBe(expected);
    }
    s.poller.stop();
  });

  it("quest board: at most 4 quests; none for a project without repo or a private one", async () => {
    const { w, routes } = world();
    w.prs = [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, state: "open", title: `PR ${n}`, merged_at: null, updated_at: `2026-01-02T1${n}:00:00Z` }));
    const s = setup(routes);
    await s.poller.start(s.emit);
    s.poller.stop();
    expect(s.poller.quests().map((q) => q.number)).toEqual([6, 5, 4, 3]);
    const priv = world();
    priv.w.repo = { status: 200, body: { private: true, default_branch: "main" } };
    priv.w.prs = [{ number: 1, state: "open", title: "SECRET", merged_at: null, updated_at: "2026-01-02T10:00:00Z" }];
    const t = setup(priv.routes);
    await t.poller.start(t.emit);
    t.poller.stop();
    expect(t.poller.quests()).toEqual([]);
  });

  it("omits invalid titles and branches but still emits", async () => {
    const { w, routes } = world();
    const s = setup(routes);
    await s.poller.start(s.emit);
    w.prs = [{ number: 3, state: "open", title: "x".repeat(200), merged_at: null }];
    w.runs = [{ id: 1, status: "completed", conclusion: "success", head_branch: "bad branch;", updated_at: new Date(s.time.t + 1).toISOString() }];
    s.time.t += 10;
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.events).toEqual([
      { type: "pr.opened", ts: s.time.t, project: "demo", number: 3 },
      { type: "ci.finished", ts: s.time.t, project: "demo", run: 1, ok: true },
    ]);
  });

  it("sends If-None-Match and treats 304 as unchanged", async () => {
    const { w, routes } = world();
    let n = 0;
    routes["/repos/o/r/pulls?"] = (_u, init) => {
      n++;
      const inm = (init.headers as Record<string, string>)["if-none-match"];
      return inm === '"e1"' ? { status: 304 } : { body: w.prs, headers: { etag: '"e1"' } };
    };
    const s = setup(routes);
    await s.poller.start(s.emit);
    await s.poller.pollOnce();
    s.poller.stop();
    expect(n).toBe(2);
    expect(s.calls.filter((c) => c.url.includes("/pulls?")).at(-1)!.headers["if-none-match"]).toBe('"e1"');
    expect(s.events).toEqual([]);
  });

  it("backs off until the rate limit reset", async () => {
    const { routes } = world();
    const time = { t: 1_000_000 };
    routes["/repos/o/r/actions/runs"] = () => ({ body: { workflow_runs: [] }, headers: { "x-ratelimit-remaining": "3", "x-ratelimit-reset": String(time.t / 1000 + 600) } });
    const s = setup(routes, { time });
    await s.poller.start(s.emit);
    const before = s.calls.length;
    time.t += 60_000;
    await s.poller.pollOnce();
    expect(s.calls.length).toBe(before);
    time.t += 600_000;
    await s.poller.pollOnce();
    expect(s.calls.length).toBeGreaterThan(before);
    s.poller.stop();
  });

  it("survives network errors and retries initialisation", async () => {
    const { routes } = world();
    let fail = true;
    const orig = routes["/repos/o/r"]!;
    routes["/repos/o/r"] = (u, i) => (fail ? "throw" : orig(u, i));
    const s = setup(routes);
    await expect(s.poller.start(s.emit)).resolves.toBeUndefined();
    expect(s.poller.get("demo")).toBeNull();
    fail = false;
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.poller.get("demo")).not.toBeNull();
  });

  it("sends the token only as Authorization header", async () => {
    const { routes } = world();
    const s = setup(routes, { token: "secret-token" });
    await s.poller.start(s.emit);
    s.poller.stop();
    expect(s.calls[0]!.headers.authorization).toBe("Bearer secret-token");
    expect(s.calls.every((c) => !c.url.includes("secret-token"))).toBe(true);
  });

  it("costs 3 requests per quiet cycle", async () => {
    const { routes } = world();
    const s = setup(routes);
    await s.poller.start(s.emit);
    const n = s.calls.length;
    expect(n).toBe(2 + 3);
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.calls.length - n).toBe(3);
  });

  const hhmm = (sec: number) => {
    const d = new Date(sec * 1000);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  it("warns once when the limit is used up, again only after a good answer", async () => {
    const { routes } = world();
    const time = { t: 1_000_000 };
    const reset = time.t / 1000 + 600;
    let limited = true;
    const lim = { status: 403, body: { message: "rate limit" }, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) } };
    for (const k of Object.keys(routes)) {
      const orig = routes[k]!;
      routes[k] = (u, i) => (limited ? lim : orig(u, i));
    }
    const s = setup(routes, { time, token: "tok_SECRET" });
    await s.poller.start(s.emit);
    const msg = `github: rate limit reached, PR lines pause until ${hhmm(reset)} (set GITHUB_TOKEN for 5000/h)`;
    expect(s.warns).toEqual([msg]);
    time.t += 700_000;
    await s.poller.pollOnce();
    expect(s.warns).toEqual([msg]);
    limited = false;
    time.t += 700_000;
    await s.poller.pollOnce();
    limited = true;
    time.t += 700_000;
    await s.poller.pollOnce();
    s.poller.stop();
    expect(s.warns).toHaveLength(2);
    expect(JSON.stringify(s.warns)).not.toContain("tok_SECRET");
  });

  it("warns at the start when there is no token", async () => {
    const { routes } = world();
    const s = setup(routes);
    await s.poller.start(s.emit);
    s.poller.stop();
    expect(s.warns).toEqual(["github: no GITHUB_TOKEN, 60 requests/h are not enough for 1 repos"]);
    const t = setup(world().routes, { token: "x" });
    await t.poller.start(t.emit);
    t.poller.stop();
    expect(t.warns).toEqual([]);
  });
});
