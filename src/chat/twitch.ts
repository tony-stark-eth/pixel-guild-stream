/**
 * Twitch Helix chat client with token refresh. Only this file talks to Twitch,
 * and only through the injected `fetch`. Tokens are never logged and never put
 * into an error or a return value.
 */
import fs from "node:fs";
import path from "node:path";

const HELIX_URL = "https://api.twitch.tv/helix/chat/messages";
const TOKEN_URL = "https://id.twitch.tv/oauth2/token";

export interface ChatFs {
  read(file: string): string;
  /** Creates or replaces `file` with this mode. */
  write(file: string, text: string, mode: number): void;
  rename(from: string, to: string): void;
  remove(file: string): void;
}

export const nodeChatFs: ChatFs = {
  read: (f) => fs.readFileSync(f, "utf8"),
  write: (f, text, mode) => fs.writeFileSync(f, text, { mode }),
  rename: (a, b) => fs.renameSync(a, b),
  remove: (f) => fs.rmSync(f, { force: true }),
};

export interface TwitchCredentials {
  clientId: string;
  chatUserId: string;
  broadcasterId: string;
  accessToken: string;
  refreshToken: string;
}

const REQUIRED = [
  "TWITCH_CLIENT_ID",
  "TWITCH_CHAT_USER_ID",
  "TWITCH_CHAT_ACCESS_TOKEN",
  "TWITCH_CHAT_REFRESH_TOKEN",
] as const;

/** KEY=VALUE lines; `#` comments, optional `export `, optional quotes. */
export function parseEnv(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2]!.trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0]!)) v = v.slice(1, -1);
    out.set(m[1]!, v);
  }
  return out;
}

export type CredentialsResult =
  | { ok: true; credentials: TwitchCredentials }
  | { ok: false; reason: string };

/** The reason names files and keys, never values. */
export function loadCredentials(file: string, io: ChatFs = nodeChatFs): CredentialsResult {
  let text: string;
  try {
    text = io.read(file);
  } catch {
    return { ok: false, reason: `credentials file ${file} is missing or unreadable` };
  }
  const env = parseEnv(text);
  const missing = REQUIRED.filter((k) => !env.get(k));
  if (missing.length > 0) return { ok: false, reason: `credentials file ${file} lacks ${missing.join(", ")}` };
  const chatUserId = env.get("TWITCH_CHAT_USER_ID")!;
  return {
    ok: true,
    credentials: {
      clientId: env.get("TWITCH_CLIENT_ID")!,
      chatUserId,
      broadcasterId: env.get("TWITCH_BROADCASTER_ID") || chatUserId,
      accessToken: env.get("TWITCH_CHAT_ACCESS_TOKEN")!,
      refreshToken: env.get("TWITCH_CHAT_REFRESH_TOKEN")!,
    },
  };
}

/** Replaces the two token lines, keeps everything else. Temp file in the same directory, then rename, mode 0600. */
export function writeTokens(file: string, access: string, refresh: string, io: ChatFs = nodeChatFs): void {
  const updates = new Map([
    ["TWITCH_CHAT_ACCESS_TOKEN", access],
    ["TWITCH_CHAT_REFRESH_TOKEN", refresh],
  ]);
  const old = io.read(file);
  const lines = old.split("\n").map((line) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    const key = m?.[1];
    if (key && updates.has(key)) {
      const v = updates.get(key)!;
      updates.delete(key);
      return `${key}=${v}`;
    }
    return line;
  });
  let body = lines.join("\n");
  if (updates.size > 0) {
    if (body !== "" && !body.endsWith("\n")) body += "\n";
    for (const [k, v] of updates) body += `${k}=${v}\n`;
  }
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  try {
    io.write(tmp, body, 0o600);
    io.rename(tmp, file);
  } catch (e) {
    try {
      io.remove(tmp);
    } catch {
      // nothing more to do
    }
    throw e;
  }
}

export interface SendResult {
  ok: boolean;
  /** HTTP status of the last request; 0 for a network or file error. */
  status: number;
  /** Epoch ms from `Ratelimit-Reset`, when known. */
  resetAt?: number;
}

export interface ApiResult {
  /** HTTP status of the last request; 0 for a network error. */
  status: number;
  /** Parsed JSON answer when there was one, else null. */
  body: unknown;
  /** Epoch ms from the `Ratelimit-Reset` header (epoch seconds), when the answer had one. */
  resetAt?: number;
}

/** Shared token state: one 401 refresh for every caller, tokens written back once. */
export interface TwitchApi {
  readonly credentials: Readonly<TwitchCredentials>;
  /** POST JSON to a Helix URL. On 401: refresh once (or reuse a refresh that just happened), retry once. */
  postJson(url: string, body: unknown): Promise<ApiResult>;
  /** GET a Helix URL with the same 401 handling as `postJson`. */
  getJson(url: string): Promise<ApiResult>;
  /** PATCH JSON to a Helix URL with the same 401 handling as `postJson`. Success is often 204 with no body. */
  patchJson(url: string, body: unknown): Promise<ApiResult>;
}

export interface TwitchClient {
  send(message: string): Promise<SendResult>;
  readonly api: TwitchApi;
}

export interface TwitchClientOptions {
  credentials: TwitchCredentials;
  /** Where refreshed tokens are written back. */
  envFile: string;
  fetch: typeof fetch;
  fs?: ChatFs;
  warn?: (line: string) => void;
}

export function createTwitchClient(opts: TwitchClientOptions): TwitchClient {
  const io = opts.fs ?? nodeChatFs;
  const warn = opts.warn ?? (() => {});
  const creds = { ...opts.credentials };
  let refreshing: Promise<boolean> | null = null;

  /** True when new tokens are stored on disk and in memory. */
  const doRefresh = async (): Promise<boolean> => {
    let res: Response;
    try {
      res = await opts.fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: creds.clientId,
          grant_type: "refresh_token",
          refresh_token: creds.refreshToken,
        }).toString(),
      });
    } catch {
      warn("chat: token refresh failed (network error)");
      return false;
    }
    if (!res.ok) {
      warn(`chat: token refresh failed (status ${res.status})`);
      return false;
    }
    let access: unknown;
    let next: unknown;
    try {
      const body = (await res.json()) as Record<string, unknown>;
      access = body["access_token"];
      next = body["refresh_token"];
    } catch {
      // handled below
    }
    if (typeof access !== "string" || access === "" || typeof next !== "string" || next === "") {
      warn("chat: token refresh failed (unexpected answer)");
      return false;
    }
    // One-time-use refresh token: persist before using anything.
    try {
      writeTokens(opts.envFile, access, next, io);
    } catch {
      warn("chat: token refresh succeeded but the credentials file could not be written");
      return false;
    }
    creds.accessToken = access;
    creds.refreshToken = next;
    return true;
  };

  const refresh = (): Promise<boolean> => {
    refreshing ??= doRefresh().finally(() => {
      refreshing = null;
    });
    return refreshing;
  };

  type Method = "GET" | "POST" | "PATCH";
  const attempt = async (method: Method, url: string, body?: unknown): Promise<ApiResult> => {
    try {
      const res = await opts.fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${creds.accessToken}`,
          "Client-Id": creds.clientId,
          ...(method !== "GET" ? { "Content-Type": "application/json" } : {}),
        },
        ...(method !== "GET" ? { body: JSON.stringify(body) } : {}),
      });
      let parsed: unknown = null;
      try {
        parsed = await res.json();
      } catch {
        // no body
      }
      const reset = Number(res.headers?.get("ratelimit-reset"));
      return {
        status: res.status,
        body: parsed,
        ...(res.headers?.get("ratelimit-reset") && Number.isFinite(reset) && reset > 0 ? { resetAt: reset * 1000 } : {}),
      };
    } catch {
      return { status: 0, body: null };
    }
  };

  const withRefresh = async (method: Method, url: string, body?: unknown): Promise<ApiResult> => {
    const used = creds.accessToken;
    let r = await attempt(method, url, body);
    if (r.status === 401) {
      // Another caller may have refreshed meanwhile: then just retry.
      if (creds.accessToken !== used || (await refresh())) r = await attempt(method, url, body);
    }
    return r;
  };

  const api: TwitchApi = {
    credentials: creds,
    postJson: (url, body) => withRefresh("POST", url, body),
    getJson: (url) => withRefresh("GET", url),
    patchJson: (url, body) => withRefresh("PATCH", url, body),
  };

  return {
    api,
    async send(message) {
      const r = await api.postJson(HELIX_URL, {
        broadcaster_id: creds.broadcasterId,
        sender_id: creds.chatUserId,
        message,
      });
      return {
        ok: r.status >= 200 && r.status < 300,
        status: r.status,
        ...(r.resetAt !== undefined ? { resetAt: r.resetAt } : {}),
      };
    },
  };
}
