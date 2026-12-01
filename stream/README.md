# stream box

Renders the built web scene in Chromium (Xvfb + PulseAudio null sink) and encodes
picture and sound with ffmpeg: 1280x720, 30 fps, H.264 veryfast 4500k CBR-like,
keyframe every 2 s, AAC 160k 48 kHz stereo.

## Build and record a test file

    npm run web:build
    docker build -f stream/Dockerfile -t ccstream-box .
    mkdir -p out && docker run --rm --user $(id -u):$(id -g) -v "$PWD/out:/out" ccstream-box

Writes `/out/test.mp4` (30 s). Run as your own uid so the mounted directory is writable.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `SCENE_URL` | `http://127.0.0.1:4781/index.html?source=demo&seed=1&scale=2` | page shown (static server for `web/dist` on 4781 inside the container) |
| `OUTPUT` | `/out/test.mp4` | file target |
| `DURATION` | `30` | seconds to record |
| `RTMP_URL` | unset | if set, push FLV there until stopped; its value is never logged |

SIGTERM stops ffmpeg cleanly. The container exits non-zero if the browser or ffmpeg dies.
The build context excludes `.env`, `stream.config.yaml`, `recordings/`, `state/` and `node_modules` via `.dockerignore`.

## Updating the scene while streaming

The static server serves `/scene` when that directory is mounted and contains `index.html`
(checked per request); otherwise it serves the copy baked into the image. `.html` and
`version.json` are sent with `Cache-Control: no-store`.

    docker run -d --name ccbox --user $(id -u):$(id -g) -v "$PWD/out:/out" \
      -v <repo>/web/dist:/scene:ro ccstream-box

After `npm run web:build` (or replacing the files), reload the page without touching ffmpeg:

    stream/reload.sh ccbox      # Page.reload over Chromium's DevTools port (127.0.0.1:9222, container-internal)

Browser and ffmpeg do not depend on the scene files; a reload only briefly shows the loading page.
Mount the directory (not single files) and replace files in place or swap the directory contents.

## Live stream

- `TWITCH_STREAM_KEY` (without `RTMP_URL`) pushes to `rtmp://live.twitch.tv/app/<key>`; `RTMP_URL` overrides.
  The URL and the bare key are masked in all log output.
- `AUDIO_GAIN_DB` (default 5) is applied before the AAC encoder, followed by `alimiter=limit=0.89:level=0`.
- `stream/run.sh` starts the built image detached as `ccstream-box` (`--restart unless-stopped`, env from `<repo>/.env`,
  scene mounted from `web/dist`); `stream/stop.sh` stops and removes it. If ffmpeg or the browser dies
  (e.g. dropped RTMP connection) the container exits non-zero and Docker restarts the whole box.
  Docker `--env-file` does not strip quotes: write `TWITCH_STREAM_KEY=abc`, not `TWITCH_STREAM_KEY="abc"`.

## Live source and page switching

Host networking lets the page reach the host's stream server (`ws://127.0.0.1:4780`, which only accepts
the origins `http://localhost` and `http://127.0.0.1`):

    BOX_NETWORK=host SCENE_URL='http://127.0.0.1:4781/index.html?ws=ws://127.0.0.1:4780&scale=2' stream/run.sh

Default is the bridge network. `SCENE_PORT` (default 4781, static server) and `DEVTOOLS_PORT` (default 9222)
are configurable; both stay bound to 127.0.0.1 only, which under host networking means the host's loopback.
Under host networking the container also shares the host's abstract X socket namespace (display `:99`).

Switch the running page without touching the encoder:

    stream/goto.sh 'http://127.0.0.1:4781/index.html?ws=ws://127.0.0.1:4780&scale=2' ccstream-box   # live
    stream/goto.sh 'http://127.0.0.1:4781/index.html?source=demo&seed=1&scale=2' ccstream-box       # demo

`goto.sh` accepts only `http://127.0.0.1:<port>/...` or `http://localhost:<port>/...`. With the default
`SCENE_PORT`/`DEVTOOLS_PORT` both scripts work on any container; the ports are read from its environment.
