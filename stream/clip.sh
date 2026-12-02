#!/usr/bin/env bash
# Cut a vertical 9:16 clip out of the ring buffer the live encoder keeps.
# usage: clip.sh <kind> <before_s> <after_s>
#
# The box writes 6 s Matroska segments (16, wrapping) to a host tmpfs dir (stream/run.sh mounts
# $CLIPBUF_DIR, default /dev/shm/ccstream-clipbuf, as /clipbuf). This script runs entirely
# on the host: no docker, no load inside the box. It waits <after_s>, takes the last
# before+after seconds and writes recordings/clips/YYYYMMDD-HHMMSS-<kind>.mp4 in 1080x1920:
# a zoom of the hall centre on top, the full 16:9 frame below, a blurred darkened copy
# behind. Keeps at most 60 clips.
set -euo pipefail

kind="${1:-manual}"; before="${2:-6}"; after="${3:-20}"
[[ "$kind" =~ ^[a-z0-9-]{1,24}$ ]] || { echo "clip: bad kind" >&2; exit 2; }
[[ "$before" =~ ^[0-9]{1,2}$ && "$after" =~ ^[0-9]{1,2}$ ]] || { echo "clip: bad seconds" >&2; exit 2; }
FFMPEG="${FFMPEG:-ffmpeg}"; FFPROBE="${FFPROBE:-ffprobe}"
BUF="${CLIPBUF_DIR:-/dev/shm/ccstream-clipbuf}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$ROOT/recordings/clips"
mkdir -p "$OUT_DIR"
KEEP=60
len=$(( before + after ))
(( len <= 80 )) || { echo "clip: at most 80 s (the buffer holds about 96 s)" >&2; exit 2; }

sleep "$after"
stamp="$(date +%Y%m%d-%H%M%S)"
name="$stamp-$kind.mp4"
work="$(mktemp -d "$OUT_DIR/.work-XXXXXX")"
cleanup() { rm -f -- "$work"/all.mkv "$work"/list.txt "$work"/out.mp4 2>/dev/null || true; rmdir "$work" 2>/dev/null || true; }
trap cleanup EXIT

# segments written during the window (plus one before it), oldest first
now=$(date +%s)
mapfile -t files < <(find "$BUF" -maxdepth 1 -name 'seg*.mkv' -size +64k -newermt "@$(( now - len - 8 ))" -printf '%T@ %p\n' 2>/dev/null | sort -n | cut -d' ' -f2-)
(( ${#files[@]} > 0 )) || { echo "clip: no segments in $BUF" >&2; exit 3; }
# (the host ffmpeg crashes on MPEG-TS, so the box writes Matroska segments)
: > "$work/list.txt"
for f in "${files[@]}"; do echo "file '$f'" >> "$work/list.txt"; done
nice -n 19 "$FFMPEG" -hide_banner -loglevel error -f concat -safe 0 -i "$work/list.txt" -c copy "$work/all.mkv"
dur=$("$FFPROBE" -v error -show_entries format=duration -of csv=p=0 "$work/all.mkv")
start=$(awk -v d="$dur" -v l="$len" 'BEGIN{s=d-l; if(s<0)s=0; printf "%.2f", s}')
# top: zoom of the hall centre (neighbor keeps the pixels hard); below: the full frame; blurred rest behind
nice -n 19 "$FFMPEG" -hide_banner -loglevel error -y -ss "$start" -i "$work/all.mkv" \
  -filter_complex "[0:v]split=3[a][b][c];[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=6:2,eq=brightness=-0.3,scale=1080:1920:flags=bilinear[bg];[b]crop=640:640:320:0,scale=1080:1080:flags=neighbor[zoom];[c]scale=1080:608:flags=area[full];[zoom][full]vstack[stack];[bg][stack]overlay=0:116,format=yuv420p[v]" \
  -map "[v]" -map 0:a? -c:v libx264 -preset veryfast -crf 20 -r 30 -c:a aac -b:a 128k -movflags +faststart "$work/out.mp4"
mv -- "$work/out.mp4" "$OUT_DIR/$name"

# keep the newest $KEEP clips
ls -1t "$OUT_DIR"/*.mp4 2>/dev/null | tail -n +$(( KEEP + 1 )) | while read -r old; do rm -f -- "$old"; done
echo "$OUT_DIR/$name"
