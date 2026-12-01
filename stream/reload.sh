#!/usr/bin/env bash
# Reload the scene page in a running ccstream-box container (ffmpeg keeps running).
# Usage: stream/reload.sh [container-name]   (default: ccbox)
set -euo pipefail
exec docker exec "${1:-ccbox}" node -e '
const t = await (await fetch(`http://127.0.0.1:${process.env.DEVTOOLS_PORT ?? 9222}/json`)).json();
const page = t.find((x) => x.type === "page");
if (!page) { console.error("no page target"); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Page.reload", params: { ignoreCache: true } }));
ws.onmessage = (m) => { if (JSON.parse(m.data).id === 1) { console.log("reloaded"); process.exit(0); } };
ws.onerror = () => { console.error("ws error"); process.exit(1); };
setTimeout(() => { console.error("timeout"); process.exit(1); }, 5000);
' --input-type=module
