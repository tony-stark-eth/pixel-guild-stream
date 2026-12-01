#!/usr/bin/env bash
# Point the running box browser at a new scene URL without restarting the box
# or the encoder (the stream keeps going). Usage: stream/navigate.sh <box> <url>
# Note: a later box recreate still uses the SCENE_URL it was started with.
set -euo pipefail
box="${1:?box name}"
url="${2:?scene url}"
case "$url" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *) echo "refusing non-local url" >&2; exit 2 ;;
esac
exec docker exec -e SCENE_TARGET="$url" "$box" node -e '
const t = await (await fetch(`http://127.0.0.1:${process.env.DEVTOOLS_PORT ?? 9222}/json`)).json();
const page = t.find((x) => x.type === "page");
if (!page) { console.error("no page target"); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Page.navigate", params: { url: process.env.SCENE_TARGET } }));
ws.onmessage = (m) => { const r = JSON.parse(m.data); if (r.id === 1) { if (r.error || r.result?.errorText) { console.error("navigate failed"); process.exit(1); } console.log("navigated"); process.exit(0); } };
ws.onerror = () => { console.error("ws error"); process.exit(1); };
setTimeout(() => { console.error("timeout"); process.exit(1); }, 5000);
' --input-type=module
