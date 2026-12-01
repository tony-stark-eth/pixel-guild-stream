#!/usr/bin/env bash
# Navigate the page of a running box to another local URL; ffmpeg keeps running.
# Usage: stream/goto.sh <url> [container]   (default container: ccstream-box)
set -euo pipefail
url="${1:?usage: goto.sh <url> [container]}"
[[ "$url" =~ ^http://(127\.0\.0\.1|localhost):[0-9]{2,5}/[^[:space:]]*$ ]] || { echo "goto.sh: only http://127.0.0.1:<port>/... or http://localhost:<port>/... allowed" >&2; exit 1; }
exec docker exec -e GOTO_URL="$url" "${2:-ccstream-box}" node --input-type=module -e '
const port = process.env.DEVTOOLS_PORT ?? 9222;
const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = t.find((x) => x.type === "page");
if (!page) { console.error("no page target"); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Page.navigate", params: { url: process.env.GOTO_URL } }));
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { console.log(d.error ? "error" : "navigated"); process.exit(d.error ? 1 : 0); } };
ws.onerror = () => { console.error("ws error"); process.exit(1); };
setTimeout(() => { console.error("timeout"); process.exit(1); }, 5000);
'
