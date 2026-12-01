import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import type { StreamEvent } from "../events.ts";
import type { EventSink } from "../ports.ts";

const ORIGIN_OK = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_CLIENT_BYTES = 1024;

export function originAllowed(origin: string | undefined): boolean {
  if (origin === undefined) return true;
  return ORIGIN_OK.test(origin) || origin === "file://";
}

export interface ServerOptions {
  host: string;
  port: number;
  snapshot: () => StreamEvent;
}

export class StreamServer implements EventSink {
  readonly #host: string;
  readonly #port: number;
  readonly #snapshot: () => StreamEvent;
  #wss: WebSocketServer | null = null;

  constructor(opts: ServerOptions) {
    this.#host = opts.host;
    this.#port = opts.port;
    this.#snapshot = opts.snapshot;
  }

  /** The bound port (useful with port 0); null when not started. */
  get port(): number | null {
    const addr = this.#wss?.address();
    return addr && typeof addr === "object" ? (addr as AddressInfo).port : null;
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const wss = new WebSocketServer({
        host: this.#host,
        port: this.#port,
        maxPayload: MAX_CLIENT_BYTES,
        verifyClient: (info: { origin: string; req: IncomingMessage }) =>
          originAllowed(info.req.headers.origin),
      });
      wss.once("error", reject);
      wss.once("listening", () => {
        wss.off("error", reject);
        wss.on("error", () => {});
        this.#wss = wss;
        resolve();
      });
      wss.on("connection", (ws) => {
        ws.on("error", () => ws.terminate());
        // Everything clients send is ignored; oversized frames are rejected by maxPayload.
        ws.on("message", () => {});
        try {
          ws.send(JSON.stringify(this.#snapshot()));
        } catch {
          ws.terminate();
        }
      });
    });
  }

  stop(): Promise<void> {
    const wss = this.#wss;
    this.#wss = null;
    if (!wss) return Promise.resolve();
    for (const c of wss.clients) c.terminate();
    return new Promise((resolve) => wss.close(() => resolve()));
  }

  send(event: StreamEvent): void {
    const wss = this.#wss;
    if (!wss) return;
    const data = JSON.stringify(event);
    for (const c of wss.clients) {
      if (c.readyState === WebSocket.OPEN) c.send(data);
    }
  }
}
