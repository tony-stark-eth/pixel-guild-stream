import { BranchLabel, StreamEvent, TitleLabel } from "../events.ts";
import type { RaiseAnomaly, TrackedFiles } from "../ports.ts";

export interface PollerOptions {
  projects: { id: string; repo: string | null }[];
  pollSeconds: number;
  /** Only ever sent as an Authorization header. Never logged. */
  token?: string;
  fetch?: typeof fetch;
  now?: () => number;
  raise: RaiseAnomaly;
  /** One line per message; numbers and fixed words only. */
  warn?: (line: string) => void;
}

type Json = Record<string, unknown>;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const API = "https://api.github.com";

/** What the poller knows of a PR. `commits` is the last count asked for, `commitsFor` the `updated_at` it was asked at. */
interface PrState {
  open: boolean;
  merged: boolean;
  title?: string;
  updated?: string;
  commits?: number;
  commitsFor?: string;
  commitsSeen?: boolean;
}

/** Per workflow run: finished already, the ritual was announced, the last `done` count sent. */
interface RunState {
  done: boolean;
  started: boolean;
  sent: number | null;
  /** Last status seen in the run list. */
  status: string;
}

interface Tracked {
  id: string;
  repo: string;
  disabled: boolean;
  initialized: boolean;
  branch: string;
  files: ReadonlySet<string> | null;
  prs: Map<number, PrState>;
  /** Last CI state per PR number (rule 40). */
  ci: Map<number, "green" | "red" | "running">;
  prsReady: boolean;
  lastSha: string | null;
  commitsReady: boolean;
    runs: Map<number, RunState>;
  runsReady: boolean;
  baseline: number;
}

type Result = { status: number; body: unknown } | "unchanged" | null;

const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj).filter((x): x is Json => x !== null) : []);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const posInt = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined;

export class GithubPoller implements TrackedFiles {
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  readonly #token: string | undefined;
  readonly #pollMs: number;
  readonly #projects = new Map<string, Tracked>();
  readonly #etags = new Map<string, string>();
  readonly #warn: (line: string) => void;
  #backoffUntil = 0;
  #nightKey = "";
  #limitWarned = false;
  #emit: ((e: StreamEvent) => void) | null = null;
  #timer: NodeJS.Timeout | null = null;
  #running: Promise<void> | null = null;

  constructor(opts: PollerOptions) {
    this.#fetch = opts.fetch ?? fetch;
    this.#now = opts.now ?? Date.now;
    this.#token = opts.token;
    this.#warn = opts.warn ?? (() => {});
    this.#pollMs = opts.pollSeconds * 1000;
    for (const p of opts.projects) {
      if (p.repo === null) continue;
      this.#projects.set(p.id, {
        id: p.id,
        repo: p.repo,
        disabled: !REPO.test(p.repo),
        initialized: false,
        branch: "",
        files: null,
        prs: new Map(),
        ci: new Map(),
        prsReady: false,
        lastSha: null,
        commitsReady: false,
        runs: new Map(),
        runsReady: false,
        baseline: 0,
      });
    }
  }

  get(projectId: string): ReadonlySet<string> | null {
    const p = this.#projects.get(projectId);
    return p && !p.disabled ? p.files : null;
  }

  async start(emit: (e: StreamEvent) => void): Promise<void> {
    this.#emit = emit;
    const repos = [...this.#projects.values()].filter((p) => !p.disabled).length;
    if (!this.#token && repos > 0) {
      this.#warn(`github: no GITHUB_TOKEN, 60 requests/h are not enough for ${repos} repos`);
    }
    await this.pollOnce();
    this.#timer = setInterval(() => void this.pollOnce(), this.#pollMs);
    this.#timer.unref();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    this.#emit = null;
  }

  /** One cycle over all projects. Never throws. Overlapping calls share one run. */
  pollOnce(): Promise<void> {
    this.#running ??= this.#cycle().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #cycle(): Promise<void> {
    for (const p of this.#projects.values()) {
      if (p.disabled || this.#now() < this.#backoffUntil) continue;
      try {
        if (!p.initialized && !(await this.#init(p))) continue;
        if (p.disabled) continue;
        await this.#pulls(p);
        await this.#commits(p);
        await this.#actions(p);
      } catch {
        // survive anything; next cycle retries
      }
    }
  }

  async #request(path: string, useEtag = true): Promise<Result> {
    const url = API + path;
    const headers: Record<string, string> = {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "ccstream",
    };
    if (this.#token) headers.authorization = `Bearer ${this.#token}`;
    const etag = useEtag ? this.#etags.get(url) : undefined;
    if (etag) headers["if-none-match"] = etag;
    let res: Response;
    try {
      res = await this.#fetch(url, { headers });
    } catch {
      return null;
    }
    const remaining = Number(res.headers.get("x-ratelimit-remaining"));
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const exhausted =
      (res.headers.get("x-ratelimit-remaining") !== null && remaining < 10 && Number.isFinite(reset)) ||
      ((res.status === 403 || res.status === 429) && Number.isFinite(reset) && reset > 0);
    if (exhausted) {
      this.#backoffUntil = Math.max(this.#backoffUntil, reset * 1000);
      if (!this.#limitWarned) {
        this.#limitWarned = true;
        const at = new Date(reset * 1000);
        const hhmm = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
        this.#warn(`github: rate limit reached, PR lines pause until ${hhmm} (set GITHUB_TOKEN for 5000/h)`);
      }
    } else if (res.ok || res.status === 304) {
      this.#limitWarned = false;
    }
    if (res.status === 304) return "unchanged";
    let body: unknown = null;
    if (res.ok) {
      try {
        body = await res.json();
      } catch {
        return null;
      }
      const tag = res.headers.get("etag");
      if (useEtag && tag) this.#etags.set(url, tag);
    }
    return { status: res.status, body };
  }

  async #init(p: Tracked): Promise<boolean> {
    const r = await this.#request(`/repos/${p.repo}`, false);
    if (r === null || r === "unchanged") return false;
    if (r.status === 404 || r.status === 451) {
      p.disabled = true;
      return false;
    }
    const repo = obj(r.body);
    if (r.status !== 200 || !repo) return false;
    const branch = str(repo.default_branch);
    if (repo.private !== false || !branch) {
      p.disabled = true;
      return false;
    }
    p.branch = branch;
    p.initialized = true;
    p.baseline = this.#now();
    await this.#refreshFiles(p);
    return true;
  }

  async #refreshFiles(p: Tracked): Promise<void> {
    const r = await this.#request(
      `/repos/${p.repo}/git/trees/${encodeURIComponent(p.branch)}?recursive=1`,
      false,
    );
    if (r === null || r === "unchanged" || r.status !== 200) return;
    const tree = arr(obj(r.body)?.tree);
    p.files = new Set(
      tree.filter((t) => t.type === "blob").map((t) => str(t.path)).filter((x): x is string => !!x),
    );
  }

  #out(e: unknown): void {
    const parsed = StreamEvent.safeParse(e);
    if (parsed.success) this.#emit?.(parsed.data);
  }

  async #pulls(p: Tracked): Promise<void> {
    const r = await this.#request(
      `/repos/${p.repo}/pulls?state=all&sort=updated&direction=desc&per_page=20`,
    );
    if (r === null || r === "unchanged" || r.status !== 200) return;
    const first = !p.prsReady;
    p.prsReady = true;
    for (const pr of arr(r.body).reverse()) {
      const number = posInt(pr.number);
      if (!number) continue;
      const open = pr.state === "open";
      const mergedAt = str(pr.merged_at);
      const merged = !!mergedAt;
      const prev = p.prs.get(number);
      const entry: PrState = { open, merged };
      const ttl = TitleLabel.safeParse(pr.title);
      if (ttl.success) entry.title = ttl.data;
      const upd = str(pr.updated_at);
      if (upd !== undefined) entry.updated = upd;
      if (prev?.commits !== undefined) entry.commits = prev.commits;
      if (prev?.commitsFor !== undefined) entry.commitsFor = prev.commitsFor;
      if (prev?.commitsSeen) entry.commitsSeen = true;
      p.prs.set(number, entry);
      if (first) continue;
      const title = TitleLabel.safeParse(pr.title);
      const t = title.success ? { title: title.data } : {};
      if (!prev && open) this.#out({ type: "pr.opened", ts: this.#now(), project: p.id, number, ...t });
      // rule 40: closed without a merge: its quest leaves the board (only PRs that were seen open)
      if (prev?.open && !open && !merged) this.#out({ type: "pr.closed", ts: this.#now(), project: p.id, number });
      const fresh = prev ? !prev.merged : Date.parse(mergedAt ?? "") > p.baseline;
      if (merged && fresh) {
        const d = await this.#request(`/repos/${p.repo}/pulls/${number}`, false);
        const full = d && d !== "unchanged" && d.status === 200 ? obj(d.body) : null;
        const extra: Json = {};
        const add = posInt(full?.additions);
        const del = posInt(full?.deletions);
        const files = posInt(full?.changed_files);
        if (add !== undefined) extra.additions = add;
        if (del !== undefined) extra.deletions = del;
        if (files !== undefined) extra.files = files;
        this.#out({ type: "pr.merged", ts: this.#now(), project: p.id, number, ...t, ...extra });
      }
    }
    await this.#questCommits(p, first);
  }

  /** Rule 40: commit counts of the (at most 4) open PRs on the board; asked again only when the PR changed. */
  async #questCommits(p: Tracked, first: boolean): Promise<void> {
    const open = [...p.prs].filter(([, v]) => v.open).sort((a, b) => ((b[1].updated ?? "") < (a[1].updated ?? "") ? -1 : 1)).slice(0, 4);
    for (const [number, v] of open) {
      if (v.commits !== undefined && v.updated === v.commitsFor) continue;
      const d = await this.#request(`/repos/${p.repo}/pulls/${number}`, false);
      const full = d && d !== "unchanged" && d.status === 200 ? obj(d.body) : null;
      const commits = posInt(full?.commits);
      v.commitsFor = v.updated;
      if (commits === undefined) continue;
      const changed = v.commits !== commits;
      v.commits = commits;
      if (changed && !first && v.commitsSeen) this.#out({ type: "quest.commits", ts: this.#now(), project: p.id, number, commits: Math.min(999, commits) });
      v.commitsSeen = true;
    }
  }

  /** Rule 40: up to 4 open PRs of this project for the snapshot, newest change first. Titles are cut to 28 characters. */
  quests(projectId?: string): { project: string; number: number; title: string; commits: number; ci: "green" | "red" | "running" | "none" }[] {
    const out: { project: string; number: number; title: string; commits: number; ci: "green" | "red" | "running" | "none"; at: string }[] = [];
    for (const p of this.#projects.values()) {
      if (p.disabled || !p.prsReady || (projectId !== undefined && p.id !== projectId)) continue;
      for (const [number, v] of p.prs) {
        if (!v.open || v.title === undefined) continue;
        const chars = [...v.title];
        const title = chars.length > 28 ? `${chars.slice(0, 27).join("").trimEnd()}…` : v.title;
        out.push({ project: p.id, number, title, commits: v.commits ?? 1, ci: p.ci.get(number) ?? "none", at: v.updated ?? "" });
      }
    }
    return out
      .sort((a, b) => (b.at < a.at ? -1 : b.at > a.at ? 1 : b.number - a.number))
      .slice(0, 4)
      .map(({ at: _at, ...q }) => q);
  }

  /**
   * Rule 42: true for the first commit of a night: the local hour is 23 or later, or before 5, and no
   * commit has been marked for this night yet. A night is named by the date it began on. In memory only.
   */
  #nightShift(): boolean {
    const d = new Date(this.#now());
    const h = d.getHours();
    if (h >= 5 && h < 23) return false;
    const began = new Date(d);
    if (h < 5) began.setDate(began.getDate() - 1);
    const key = `${began.getFullYear()}-${began.getMonth() + 1}-${began.getDate()}`;
    if (this.#nightKey === key) return false;
    this.#nightKey = key;
    return true;
  }

  async #commits(p: Tracked): Promise<void> {
    const r = await this.#request(
      `/repos/${p.repo}/commits?sha=${encodeURIComponent(p.branch)}&per_page=30`,
    );
    if (r === null || r === "unchanged" || r.status !== 200) return;
    const shas = arr(r.body).map((c) => str(c.sha)).filter((s): s is string => !!s);
    if (shas.length === 0) return;
    const prev = p.lastSha;
    p.lastSha = shas[0]!;
    const first = !p.commitsReady;
    p.commitsReady = true;
    if (first || prev === shas[0]) return;
    const idx = prev ? shas.indexOf(prev) : -1;
    const count = Math.max(1, idx === -1 ? shas.length : idx);
    const branch = BranchLabel.safeParse(p.branch);
    this.#out({
      type: "commit.pushed",
      ts: this.#now(),
      project: p.id,
      count,
      ...(branch.success ? { branch: branch.data } : {}),
      ...(this.#nightShift() ? { night: true as const } : {}),
    });
    await this.#refreshFiles(p);
  }

  /** Job counts of a run in progress, or null. Only asked when the run list changed (an unchanged list returns earlier). */
  async #jobs(p: Tracked, id: number): Promise<{ done: number; total: number } | null> {
    const r = await this.#request(`/repos/${p.repo}/actions/runs/${id}/jobs?per_page=100`, false);
    if (r === null || r === "unchanged" || r.status !== 200) return null;
    const jobs = arr(obj(r.body)?.jobs);
    const total = Math.min(50, jobs.length);
    if (total < 1) return null;
    return { total, done: Math.min(total, jobs.filter((j) => j.status === "completed").length) };
  }

  async #actions(p: Tracked): Promise<void> {
    const r = await this.#request(`/repos/${p.repo}/actions/runs?per_page=20`);
    if (r === null || r === "unchanged") {
      // The list did not change, but the jobs of a running workflow can: ask them anyway (rule 37).
      if (r === "unchanged") await this.#progress(p);
      return;
    }
    if (r.status !== 200) return;
    const first = !p.runsReady;
    p.runsReady = true;
    for (const run of arr(obj(r.body)?.workflow_runs).reverse()) {
      const id = posInt(run.id);
      if (id === undefined) continue;
      const done = run.status === "completed";
      const runPr = posInt(arr(run.pull_requests)[0]?.number);
      if (runPr) {
        // rule 40: the newest run of a PR decides its seal (cancelled and skipped runs change nothing)
        if (!done) p.ci.set(runPr, "running");
        else if (run.conclusion === "success") p.ci.set(runPr, "green");
        else if (run.conclusion !== "cancelled" && run.conclusion !== "skipped") p.ci.set(runPr, "red");
      }
      const prev = p.runs.get(id);
      const prevDone = prev?.done;
      const state: RunState = { done: done || prevDone === true, started: prev?.started ?? false, sent: prev?.sent ?? null, status: str(run.status) ?? "" };
      p.runs.set(id, state);
      if (!first && !done && !state.done && prev === undefined && Date.parse(str(run.updated_at) ?? "") > p.baseline) {
        // a new run after the baseline: the ritual begins (rule 37)
        state.started = true;
        const jobs = run.status === "in_progress" ? await this.#jobs(p, id) : null;
        const branch = BranchLabel.safeParse(run.head_branch);
        const pr = posInt(arr(run.pull_requests)[0]?.number);
        this.#out({
          type: "ci.started",
          ts: this.#now(),
          project: p.id,
          run: id,
          ...(jobs ? { total: jobs.total } : {}),
          ...(branch.success ? { branch: branch.data } : {}),
          ...(pr ? { pr } : {}),
        });
        if (jobs && jobs.done > 0) {
          state.sent = jobs.done;
          this.#out({ type: "ci.progress", ts: this.#now(), project: p.id, run: id, done: jobs.done, total: jobs.total });
        }
      }
      if (first || !done || prevDone === true) continue;
      if (prevDone === undefined && !(Date.parse(str(run.updated_at) ?? "") > p.baseline)) continue;
      if (run.conclusion === "cancelled" || run.conclusion === "skipped") {
        if (state.started) this.#out({ type: "ci.cancelled", ts: this.#now(), project: p.id, run: id });
        continue;
      }
      const branch = BranchLabel.safeParse(run.head_branch);
      const pr = posInt(arr(run.pull_requests)[0]?.number);
      this.#out({
        type: "ci.finished",
        ts: this.#now(),
        project: p.id,
        run: id,
        ok: run.conclusion === "success",
        ...(branch.success ? { branch: branch.data } : {}),
        ...(pr ? { pr } : {}),
      });
    }
    await this.#progress(p);
  }

  /** Jobs of announced, unfinished runs in progress, every cycle, at most 3 runs (the newest) per project. */
  async #progress(p: Tracked): Promise<void> {
    const open = [...p.runs].filter(([, s]) => s.started && !s.done && s.status === "in_progress").slice(-3);
    for (const [id, state] of open) {
      const jobs = await this.#jobs(p, id);
      if (jobs && jobs.done !== state.sent) {
        state.sent = jobs.done;
        this.#out({ type: "ci.progress", ts: this.#now(), project: p.id, run: id, done: jobs.done, total: jobs.total });
      }
    }
  }
}
