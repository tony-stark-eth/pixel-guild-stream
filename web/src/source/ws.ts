/** WebSocket client for `ccstream run|replay`. Browser only. */
import { StreamEvent } from "../../../src/events.ts";
import type { EventSource } from "../stage/api.ts";

const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 10000;

export function wsSource(url: string): EventSource {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let backoff = BACKOFF_START_MS;
  let dropped = 0;

  return {
    start(emit, link) {
      stopped = false;
      const connect = (): void => {
        if (stopped) return;
        const ws = new WebSocket(url);
        socket = ws;
        ws.onopen = () => {
          backoff = BACKOFF_START_MS;
          link("live");
        };
        ws.onmessage = (msg: MessageEvent) => {
          let parsed: ReturnType<typeof StreamEvent.safeParse>;
          try {
            parsed = StreamEvent.safeParse(JSON.parse(String(msg.data)));
          } catch {
            parsed = StreamEvent.safeParse(undefined);
          }
          if (parsed.success) {
            emit(parsed.data);
            return;
          }
          dropped++;
          // Never log the payload, only how many messages were dropped.
          if (dropped % 100 === 1) console.warn(`ccstream: dropped ${dropped} invalid message(s)`);
        };
        let handled = false;
        const lost = (): void => {
          if (handled) return;
          handled = true;
          link("offline");
          if (stopped) return;
          timer = setTimeout(connect, backoff);
          backoff = Math.min(BACKOFF_MAX_MS, backoff * 2);
        };
        ws.onclose = lost;
        ws.onerror = lost;
      };
      link("offline");
      connect();
    },
    stop() {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      socket?.close();
      socket = null;
    },
  };
}
