/**
 * A headless Chrome on the host, driven over the DevTools protocol through a pipe
 * (`--remote-debugging-pipe`): no port, no network. Just enough of the protocol for the clip page:
 * open a page, evaluate an expression, close.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import type { Readable, Writable } from "node:stream";

export interface Page {
  /** Evaluates an expression in the page, awaits a promise, returns the value as JSON. */
  evaluate<T>(expression: string): Promise<T>;
}

export interface Browser {
  open(url: string, readyTitle: string, timeoutMs?: number): Promise<Page>;
  close(): Promise<void>;
}

interface Reply {
  id?: number;
  result?: Record<string, unknown>;
  error?: { message: string };
}

export function launchChrome(o: { bin: string; userDataDir: string; nice?: number }): Browser {
  const args = [
    "--headless=new",
    "--remote-debugging-pipe",
    "--disable-gpu",
    "--hide-scrollbars",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--allow-file-access-from-files",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    `--user-data-dir=${o.userDataDir}`,
    "about:blank",
  ];
  const [cmd, argv] = o.nice !== undefined ? ["nice", ["-n", String(o.nice), o.bin, ...args]] : [o.bin, args];
  const child: ChildProcess = spawn(cmd, argv, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const toChrome = child.stdio[3] as Writable;
  const fromChrome = child.stdio[4] as Readable;
  let nextId = 1;
  const pending = new Map<number, { resolve: (r: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  let buf = Buffer.alloc(0);
  let dead: Error | null = null;
  fromChrome.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    let z: number;
    while ((z = buf.indexOf(0)) >= 0) {
      const msg = JSON.parse(buf.subarray(0, z).toString("utf8")) as Reply;
      buf = buf.subarray(z + 1);
      if (msg.id === undefined) continue;
      const p = pending.get(msg.id);
      if (!p) continue;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result ?? {});
    }
  });
  const fail = (e: Error): void => {
    dead = e;
    for (const p of pending.values()) p.reject(e);
    pending.clear();
  };
  child.on("exit", () => fail(new Error("chrome exited")));
  child.on("error", (e) => fail(e));

  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> => {
    if (dead) return Promise.reject(dead);
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      toChrome.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + "\0");
    });
  };

  return {
    async open(url, readyTitle, timeoutMs = 30_000) {
      const { targetId } = (await send("Target.createTarget", { url: "about:blank" })) as { targetId: string };
      const { sessionId } = (await send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
      const page: Page = {
        async evaluate<T>(expression: string): Promise<T> {
          const r = (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId)) as {
            result?: { value?: unknown };
            exceptionDetails?: { text?: string; exception?: { description?: string } };
          };
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? "page error");
          return r.result?.value as T;
        },
      };
      await send("Page.navigate", { url }, sessionId);
      const until = Date.now() + timeoutMs;
      for (;;) {
        const title = await page.evaluate<string>("document.title").catch(() => "");
        if (title === readyTitle) return page;
        if (Date.now() > until) throw new Error(`page did not get ready: ${url}`);
        await new Promise((r) => setTimeout(r, 100));
      }
    },
    async close() {
      if (child.exitCode !== null || dead) return;
      await send("Browser.close").catch(() => undefined);
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 3000);
        child.once("exit", () => {
          clearTimeout(t);
          resolve();
        });
      });
    },
  };
}
