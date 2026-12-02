#!/usr/bin/env bash
# Run the (already built) stream box detached for a live stream. Does not print the env file.
# Env file with TWITCH_STREAM_KEY (or RTMP_URL) is <repo>/.env. Optional: SCENE_URL, AUDIO_GAIN_DB.
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ -r "$repo/.env" ] || { echo "run.sh: $repo/.env not readable" >&2; exit 1; }
[ -f "$repo/web/dist/index.html" ] || { echo "run.sh: web/dist missing, run npm run web:build" >&2; exit 1; }
extra=()
[ "${BOX_NETWORK:-}" = "host" ] && extra+=(--network host)
for v in SCENE_PORT DEVTOOLS_PORT; do [ -n "${!v:-}" ] && extra+=(-e "$v=${!v}"); done
[ -n "${SCENE_URL:-}" ] && extra+=(-e "SCENE_URL=$SCENE_URL")
[ -n "${AUDIO_GAIN_DB:-}" ] && extra+=(-e "AUDIO_GAIN_DB=$AUDIO_GAIN_DB")
# clip ring buffer on host tmpfs (see clip.sh); the box writes segments there through the encoder's tee output
clipbuf="${CLIPBUF_DIR:-/dev/shm/ccstream-clipbuf}"
mkdir -p "$clipbuf"
extra+=(-v "$clipbuf:/clipbuf" -e CLIPBUF_DIR=/clipbuf)
exec docker run -d --name ccstream-box --restart unless-stopped --memory 3500m --memory-swap 3500m \
  --user "$(id -u):$(id -g)" --env-file "$repo/.env" "${extra[@]}" \
  -v "$repo/web/dist:/scene:ro" ccstream-box
