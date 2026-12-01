import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { StreamServer } from "../../src/server/server.ts";
import type { StreamEvent } from "../../src/events.ts";

const snap: StreamEvent = { type: "snapshot", ts: 1, paused: true, projects: [], sessions: [] };
const ev: StreamEvent = { type: "gate.resumed", ts: 2 };

let server: StreamServer;
afterEach(async () => {
  await server.stop();
});

async function boot() {
  server = new StreamServer({ host: "127.0.0.1", port: 0, snapshot: () => snap });
  await server.start();
  return `ws://127.0.0.1:${server.port}`;
}

function connect(url: string, origin?: string) {
  const ws = new WebSocket(url, origin ? { origin } : {});
  const messages: unknown[] = [];
  ws.on("message", (d) => messages.push(JSON.parse(d.toString())));
  return { ws, messages };
}
const opened = (ws: WebSocket) => new Promise<void>((res, rej) => { ws.once("open", () => res()); ws.once("error", rej); });
const closed = (ws: WebSocket) => new Promise<number>((res) => ws.once("close", (c) => res(c)));
const until = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); };

describe("StreamServer", () => {
  it("sends the snapshot first, then events", async () => {
    const url = await boot();
    const { ws, messages } = connect(url);
    await opened(ws);
    await until(() => messages.length >= 1);
    server.send(ev);
    await until(() => messages.length >= 2);
    expect(messages).toEqual([snap, ev]);
    ws.close();
  });

  it("broadcasts to all clients", async () => {
    const url = await boot();
    const a = connect(url);
    const b = connect(url);
    await Promise.all([opened(a.ws), opened(b.ws)]);
    await until(() => a.messages.length > 0 && b.messages.length > 0);
    server.send(ev);
    await until(() => a.messages.length > 1 && b.messages.length > 1);
    expect(a.messages[1]).toEqual(ev);
    expect(b.messages[1]).toEqual(ev);
  });

  it("ignores small client messages", async () => {
    const url = await boot();
    const { ws, messages } = connect(url);
    await opened(ws);
    ws.send("hello");
    await new Promise((r) => setTimeout(r, 100));
    expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(messages).toHaveLength(1);
    ws.close();
  });

  it("closes a client that sends more than 1 KB", async () => {
    const url = await boot();
    const { ws } = connect(url);
    await opened(ws);
    const c = closed(ws);
    ws.send("x".repeat(2000));
    expect(await c).toBe(1009);
  });

  it.each(["http://localhost:5173", "http://127.0.0.1:8080", "file://"])("accepts origin %s", async (o) => {
    const url = await boot();
    const { ws } = connect(url, o);
    await opened(ws);
    ws.close();
  });

  it.each(["https://evil.example", "http://localhost.evil.example", "http://evil.example:80", "http://localhost@evil.example"])(
    "rejects origin %s",
    async (o) => {
      const url = await boot();
      const { ws } = connect(url, o);
      await expect(opened(ws)).rejects.toThrow(/40[13]/);
    },
  );

  it("accepts connections without an Origin header", async () => {
    const url = await boot();
    const { ws } = connect(url);
    await opened(ws);
    ws.close();
  });

  it("send without clients does not throw", async () => {
    await boot();
    expect(() => server.send(ev)).not.toThrow();
  });
});
