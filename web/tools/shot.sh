#!/bin/sh
# Screenshot of a page without a server.
# usage: web/tools/shot.sh <entry: main|kit|hall-preview> <query> <out.png> [width] [height]
# example: web/tools/shot.sh main "source=demo&seed=1&at=60&scale=2" /dev/shm/demo60.png
set -e
entry=$1; query=$2; png=$3; w=${4:-1280}; h=${5:-807}
out=${SHOT_OUT:-/dev/shm/ccstream-shot}
root=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$out"
(cd "$root" && SHOT_ENTRY=$entry SHOT_OUT=$out node node_modules/vite/bin/vite.js build --config web/tools/shot.config.mjs >/dev/null)
cat > "$out/page.html" <<HTML
<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="build/page.css">
<style>html,body{margin:0;background:#0c0910;overflow:hidden}#stage canvas{position:absolute;left:0;top:0;display:block}#world{image-rendering:pixelated}</style>
</head><body><div id="stage"><canvas id="world"></canvas><canvas id="text"></canvas></div><script src="build/page.js"></script></body></html>
HTML
# The window is taller than 720: headless Chrome takes some height for itself. Crop afterwards.
timeout 120 google-chrome --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
  --user-data-dir="$out/chrome" --window-size="$w,$h" --virtual-time-budget=4000 \
  --screenshot="$png" "file://$out/page.html?$query" 2>&1 | grep -E "written|timed" || true
