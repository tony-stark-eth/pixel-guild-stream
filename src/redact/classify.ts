import type { ToolKind } from "../events.ts";

const DIRECT: Record<string, ToolKind> = {
  Read: "read",
  NotebookRead: "read",
  Grep: "search",
  Glob: "search",
  ToolSearch: "search",
  Edit: "write",
  Write: "write",
  NotebookEdit: "write",
  WebSearch: "web",
  WebFetch: "web",
  Agent: "delegate",
  Task: "delegate",
  Workflow: "delegate",
  SendMessage: "message",
};

/** Higher wins when a command line holds several verbs. */
const RANK: Record<string, number> = { run: 0, container: 1, git: 2, build: 3, test: 4 };
/**
 * Shell utilities. They only decide the kind when the command line runs no
 * real program, so `node x.js | head` stays "run" while `grep -r foo src` is
 * "search". Higher wins among them.
 */
const UTILITY_RANK: Record<string, number> = { read: 1, search: 2, write: 3, web: 4 };
const NOISE = new Set(["echo", "printf", "true", "false", "sleep", "test", "[", "pwd", "date", "which", "wait", "type", "exit", "return", "source", ".", "read", "local", "unset", "trap", "shift"]);
const READ_BINS = new Set(["cat", "head", "tail", "less", "more", "wc", "ls", "tree", "stat", "file", "du", "df", "nl", "bat", "column", "sort", "uniq", "cut", "tr", "realpath", "basename", "dirname", "xxd", "od"]);
const SEARCH_BINS = new Set(["grep", "egrep", "fgrep", "rg", "ag", "find", "fd", "jq", "yq", "awk", "diff", "comm", "locate"]);
const WRITE_BINS = new Set(["mkdir", "cp", "mv", "touch", "tee", "chmod", "chown", "ln", "rm", "rmdir", "gio", "tar", "unzip", "zip", "gzip", "gunzip", "patch", "install", "truncate"]);
const WEB_BINS = new Set(["curl", "wget", "http", "https"]);

const WRAPPERS = new Set(["sudo", "env", "time", "timeout", "nohup", "nice", "command", "exec", "npx", "bunx", "rtk", "xargs"]);
const TEST_BINS = new Set(["vitest", "jest", "phpunit", "pytest", "rspec", "mocha", "playwright", "phpspec", "behat"]);
const BUILD_BINS = new Set(["tsc", "webpack", "esbuild", "rollup", "tsup", "gradle", "mvn", "cmake", "ninja", "swc"]);
const PKG = new Set(["npm", "pnpm", "yarn", "bun"]);

function baseName(token: string): string {
  const i = token.lastIndexOf("/");
  return i >= 0 ? token.slice(i + 1) : token;
}

/** Shell keywords that only structure control flow; the body decides. */
const KEYWORD_SKIP = new Set(["do", "then", "else", "elif", "{", "}", "(", ")", "!", "time", "if", "while", "until"]);
/** Keywords whose whole segment is a header (`for x in a b`, `case $x in`). */
const KEYWORD_HEADER = new Set(["for", "select", "case", "esac", "done", "fi", "function", "in"]);
/** Verbs that, with a redirect into a real file, are just writing that file. */
const REDIRECT_WRITERS = new Set([...NOISE, ...READ_BINS, ...SEARCH_BINS]);
const FILE_REDIRECT = /(^|[^>&0-9<])[0-9]?>>?\s*[^\s&>|]/;

/** Drops heredoc bodies, quoted strings and fd redirects so splitting stays honest. */
function normalize(command: string): string {
  const lines = command.split("\n");
  const out: string[] = [];
  let delim: string | null = null;
  for (const line of lines) {
    if (delim !== null) {
      if (line.trim() === delim) delim = null;
      continue;
    }
    out.push(line);
    const m = /<<-?\s*(?:'([^']+)'|"([^"]+)"|\\?([A-Za-z_][A-Za-z0-9_]*))/.exec(line);
    if (m !== null) delim = m[1] ?? m[2] ?? m[3] ?? null;
  }
  return out
    .join("\n")
    .replace(/'[^']*'|"[^"]*"/g, "Q")
    .replace(/\$\(|`|\)/g, ";")
    .replace(/[0-9]*>&[0-9-]*|&>>?\s*\S+|[0-9]*>>?\s*\/dev\/null/g, " ");
}

function segmentKind(segment: string): ToolKind | null {
  let tokens = segment.trim().split(/\s+/).filter((t) => t.length > 0);
  while (tokens[0] !== undefined && KEYWORD_SKIP.has(tokens[0])) tokens = tokens.slice(1);
  if (tokens[0] !== undefined && KEYWORD_HEADER.has(tokens[0])) return null;
  if (tokens[0]?.startsWith("(") === true || tokens[0]?.startsWith("{") === true) {
    tokens = [tokens[0].replace(/^[({]+/, ""), ...tokens.slice(1)].filter((t) => t.length > 0);
  }
  const redirectsToFile = FILE_REDIRECT.test(segment);
  // Strip env assignments, wrappers and their flags until the real verb.
  for (;;) {
    const t = tokens[0];
    if (t === undefined) return null;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
      tokens = tokens.slice(1);
    } else if (baseName(t) === "command" && (tokens[1] === "-v" || tokens[1] === "-V")) {
      return null;
    } else if (WRAPPERS.has(baseName(t))) {
      tokens = tokens.slice(1);
      if (baseName(t) === "rtk" && tokens[0] === "proxy") tokens = tokens.slice(1);
      while (tokens[0] !== undefined && (tokens[0].startsWith("-") || /^[0-9.]+[smhd]?$/.test(tokens[0]))) {
        tokens = tokens.slice(1);
      }
    } else break;
  }
  const verb = baseName(tokens[0] ?? "");
  if (verb === "") return null;
  if (verb === "cd" || verb === "pushd" || verb === "popd" || verb === "export" || verb === "set") return null;
  if (redirectsToFile && REDIRECT_WRITERS.has(verb)) return "write";
  if (NOISE.has(verb)) return null;
  const sub = tokens[1] ?? "";
  const sub2 = tokens[2] ?? "";

  if (TEST_BINS.has(verb)) return "test";
  if (verb === "python" || verb === "python3") {
    if (sub === "-m" && sub2 === "pytest") return "test";
    return "run";
  }
  if (verb === "php" && tokens.some((t) => baseName(t) === "phpunit")) return "test";
  if (verb === "make" || verb === "just" || verb === "task") {
    if (/^(test|tests|check|ci|spec|phpunit)/.test(sub)) return "test";
    if (/^(build|compile|install|dist|all)/.test(sub)) return "build";
    return "run";
  }
  if (PKG.has(verb)) {
    if (sub === "test" || sub === "t") return "test";
    if (sub === "run" || sub === "run-script") {
      if (/^(test|tests|vitest|jest|check)/.test(sub2)) return "test";
      if (/^(build|compile|typecheck|tsc|bundle)/.test(sub2)) return "build";
      return "run";
    }
    if (/^(ci|install|i|add)$/.test(sub)) return "build";
    if (sub === "build") return "build";
    if (sub === "exec" || sub === "dlx") {
      const b = baseName(sub2);
      if (TEST_BINS.has(b)) return "test";
      if (BUILD_BINS.has(b)) return "build";
    }
    return "run";
  }
  if (verb === "cargo") {
    if (sub === "test" || sub === "nextest") return "test";
    if (/^(build|check|clippy|install)$/.test(sub)) return "build";
    return "run";
  }
  if (verb === "go") {
    if (sub === "test") return "test";
    if (/^(build|install|vet|generate)$/.test(sub)) return "build";
    return "run";
  }
  if (verb === "dotnet") {
    if (sub === "test") return "test";
    if (sub === "build" || sub === "publish") return "build";
    return "run";
  }
  if (verb === "composer") {
    if (sub === "test") return "test";
    if (/^(install|update|require|dump-autoload)$/.test(sub)) return "build";
    return "run";
  }
  if (verb === "vite" || verb === "next" || verb === "nuxt" || verb === "astro") {
    return sub === "build" ? "build" : "run";
  }
  if (BUILD_BINS.has(verb)) return "build";
  if (verb === "pip" || verb === "pip3" || verb === "uv" || verb === "poetry") {
    return /^(install|sync|build)$/.test(sub) ? "build" : "run";
  }
  if (verb === "git" || verb === "gh") return "git";
  if (verb === "docker" || verb === "podman" || verb === "docker-compose" || verb === "podman-compose") {
    return "container";
  }
  if (WEB_BINS.has(verb)) return "web";
  if (WRITE_BINS.has(verb)) return "write";
  if (verb === "sed") return tokens.some((t) => /^-[a-zA-Z]*i/.test(t)) ? "write" : "read";
  if (SEARCH_BINS.has(verb)) return "search";
  if (READ_BINS.has(verb)) return "read";
  return "run";
}

export function classifyBash(command: string | undefined): ToolKind {
  if (command === undefined) return "run";
  const segments = normalize(command).split(/&&|\|\||[;|\n&]/);
  let best: ToolKind = "run";
  let utility: ToolKind | null = null;
  let ranProgram = false;
  for (const seg of segments) {
    const k = segmentKind(seg);
    if (k === null) continue;
    if (k in UTILITY_RANK) {
      if (utility === null || (UTILITY_RANK[k] ?? 0) > (UTILITY_RANK[utility] ?? 0)) utility = k;
    } else if (k === "run") {
      ranProgram = true;
    } else if ((RANK[k] ?? 0) > (RANK[best] ?? 0)) {
      best = k;
    }
  }
  if (best !== "run" || ranProgram || utility === null) return best;
  return utility;
}

export function classifyTool(name: string, command?: string): ToolKind {
  if (name === "Bash") return classifyBash(command);
  if (name.startsWith("mcp__")) return "other";
  return Object.hasOwn(DIRECT, name) ? (DIRECT[name] as ToolKind) : "other";
}
