#!/usr/bin/env bash
# Scene -> Xvfb + PulseAudio + Chromium -> ffmpeg (file or RTMP). Never prints RTMP_URL; no `set -x`.
set -uo pipefail

SCENE_PORT="${SCENE_PORT:-4781}"
DEVTOOLS_PORT="${DEVTOOLS_PORT:-9222}"
export DEVTOOLS_PORT
SCENE_URL="${SCENE_URL:-http://127.0.0.1:${SCENE_PORT}/index.html?source=demo&seed=1&scale=2}"
OUTPUT="${OUTPUT:-/out/test.mp4}"
DURATION="${DURATION:-30}"
AUDIO_GAIN_DB="${AUDIO_GAIN_DB:-5}"
if [ -z "${RTMP_URL:-}" ] && [ -n "${TWITCH_STREAM_KEY:-}" ]; then
  RTMP_URL="rtmp://live.twitch.tv/app/${TWITCH_STREAM_KEY}"
fi
# Secrets must never reach a log line: mask the URL and the bare key value.
SECRETS=()
[ -n "${TWITCH_STREAM_KEY:-}" ] && SECRETS+=("$TWITCH_STREAM_KEY")
[ -n "${RTMP_URL:-}" ] && SECRETS+=("${RTMP_URL##*/}")
mask() {
  local line s
  while IFS= read -r line; do
    line="$(printf '%s' "$line" | sed -u -E 's#rtmps?://[^ ]*#<masked>#g')"
    for s in "${SECRETS[@]}"; do [ -n "$s" ] && line="${line//"$s"/<masked>}"; done
    printf '%s\n' "$line"
  done
}
W=1280; H=720; FPS=30
export DISPLAY=:99 HOME=/tmp/home; mkdir -p /tmp/home
export XDG_RUNTIME_DIR=/tmp/xdg; mkdir -p "$XDG_RUNTIME_DIR"; chmod 700 "$XDG_RUNTIME_DIR"

PIDS=()
FFPID=""
cleanup() {
  trap - TERM INT EXIT
  for p in "${PIDS[@]}"; do kill -TERM "$p" 2>/dev/null; done
  wait 2>/dev/null
}
fail() { echo "entrypoint: $*" >&2; cleanup; exit 1; }
on_term() {
  echo "entrypoint: stopping" >&2
  if [ -n "$FFPID" ]; then kill -INT "$FFPID" 2>/dev/null; wait "$FFPID" 2>/dev/null; fi
  cleanup; exit 0
}
trap on_term TERM INT

# a restart of the same container keeps /tmp: a stale lock from a killed Xvfb would make it loop
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
Xvfb :99 -screen 0 ${W}x${H}x24 -nolisten tcp -nocursor >/dev/null 2>&1 & PIDS+=($!)
pulseaudio --daemonize=no --exit-idle-time=-1 --log-level=error -n \
  --load="module-native-protocol-unix" \
  --load="module-null-sink sink_name=box" >/dev/null 2>&1 & PIDS+=($!)
env -u RTMP_URL -u TWITCH_STREAM_KEY node /app/stream/serve.mjs /app/web/dist "$SCENE_PORT" & PIDS+=($!)

for i in $(seq 50); do xdpyinfo -display :99 >/dev/null 2>&1 && break; sleep 0.2; done
for i in $(seq 50); do pactl info >/dev/null 2>&1 && break; sleep 0.2; done
pactl set-default-sink box || fail "pulse sink missing"
for i in $(seq 50); do curl -fs "http://127.0.0.1:${SCENE_PORT}/index.html" >/dev/null && break; sleep 0.2; done

CHROME="$(ls /ms-playwright/chromium-*/chrome-linux/chrome | head -1)"
env -u RTMP_URL -u TWITCH_STREAM_KEY "$CHROME" --no-sandbox --disable-gpu --user-data-dir=/tmp/chrome-profile \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=$DEVTOOLS_PORT \
  --app="$SCENE_URL" --kiosk --window-position=0,0 --window-size=$W,$H \
  --autoplay-policy=no-user-gesture-required --no-first-run --no-default-browser-check \
  --disable-infobars --disable-session-crashed-bubble --hide-scrollbars \
  --disable-features=Translate --noerrdialogs >/dev/null 2>&1 & BPID=$!; PIDS+=($BPID)
sleep 4
kill -0 "$BPID" 2>/dev/null || fail "browser died"

ENC=(-c:v libx264 -preset veryfast -b:v 4500k -maxrate 4500k -bufsize 9000k -pix_fmt yuv420p
     -g $((FPS*2)) -keyint_min $((FPS*2)) -sc_threshold 0 -af "volume=${AUDIO_GAIN_DB}dB,alimiter=limit=0.89:level=0" -c:a aac -b:a 160k -ar 48000 -ac 2)
IN=(-thread_queue_size 512 -f x11grab -draw_mouse 0 -framerate $FPS -video_size ${W}x${H} -i :99.0+0,0 -thread_queue_size 512 -f pulse -i box.monitor)

# Clip ring buffer: the same encoder also writes 6 s matroska segments (16, wrapping) to CLIPBUF_DIR,
# a host tmpfs dir mounted by run.sh. onfail=ignore: a problem with that dir never stops the real output.
# 6 s because the segment muxer cuts at keyframes and the GOP is 2 s.
CLIP=""
if [ -n "${CLIPBUF_DIR:-}" ] && [ -d "$CLIPBUF_DIR" ] && [ -w "$CLIPBUF_DIR" ]; then
  CLIP="[f=segment:segment_time=6:segment_wrap=16:segment_format=matroska:reset_timestamps=1:onfail=ignore]${CLIPBUF_DIR}/seg%02d.mkv"
fi

if [ -n "${RTMP_URL:-}" ]; then
  echo "entrypoint: streaming to RTMP (url masked)${CLIP:+, clip buffer on}"
  if [ -n "$CLIP" ]; then
    ffmpeg -hide_banner -loglevel warning "${IN[@]}" -map 0:v -map 1:a "${ENC[@]}" -flags +global_header \
      -f tee "[f=flv:onfail=abort]${RTMP_URL}|${CLIP}" > >(mask >&2) 2>&1 &
  else
    ffmpeg -hide_banner -loglevel warning "${IN[@]}" "${ENC[@]}" -f flv "$RTMP_URL" \
      > >(mask >&2) 2>&1 &
  fi
  FFPID=$!
else
  echo "entrypoint: recording ${DURATION}s to $OUTPUT${CLIP:+, clip buffer on}"
  if [ -n "$CLIP" ]; then
    ffmpeg -hide_banner -loglevel warning -y "${IN[@]}" -t "$DURATION" -map 0:v -map 1:a "${ENC[@]}" -flags +global_header \
      -f tee "[f=mp4:movflags=+faststart]${OUTPUT}|${CLIP}" &
  else
    ffmpeg -hide_banner -loglevel warning -y "${IN[@]}" -t "$DURATION" "${ENC[@]}" -movflags +faststart "$OUTPUT" &
  fi
  FFPID=$!
fi

while kill -0 "$FFPID" 2>/dev/null; do
  kill -0 "$BPID" 2>/dev/null || { kill -INT "$FFPID" 2>/dev/null; fail "browser died"; }
  sleep 1
done
wait "$FFPID"; rc=$?
# a stream that ends by itself is a failure: exit non-zero so Docker restarts the whole box
[ -n "${RTMP_URL:-}" ] && [ $rc -eq 0 ] && rc=1
cleanup
[ $rc -eq 0 ] || echo "entrypoint: ffmpeg exited with $rc" >&2
exit $rc
