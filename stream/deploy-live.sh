#!/usr/bin/env bash
# Deploy origin/main to the running stream without interrupting it.
#   stream/deploy-live.sh web    rebuild the scene and reload the box page
#   stream/deploy-live.sh core   warm-restart the pipeline (gate stays open)
#   stream/deploy-live.sh all    both
# The box and its encoder are never touched. The pipeline runs from this
# working tree, so core requires that src/ equals origin/main.
set -euo pipefail
cd "$(dirname "$0")/.."
what="${1:?web|core|all}"
box="${BOX:-ccstream-box}"
cache="$HOME/.cache/claude-tmp/cc-session-visualize-stream"
wt="$cache/wt"
log="$cache/run.log"

git fetch -q origin

deploy_web() {
  git -C "$wt" fetch -q origin
  git -C "$wt" checkout -q --detach origin/main
  (cd "$wt" && npm run -s web:build >/dev/null)
  rsync -a "$wt/web/dist/" web/dist/
  stream/reload.sh "$box"
}

deploy_core() {
  if [ -n "$(git diff --name-only origin/main -- src)" ]; then
    echo "src/ differs from origin/main; check out main first" >&2
    exit 1
  fi
  local start
  start=$(($(wc -l <"$log") + 1))
  tmux kill-session -t ccstream-run 2>/dev/null || true
  for _ in $(seq 1 100); do
    pgrep -f "src/cli/main.ts run" >/dev/null || break
    sleep 0.1
  done
  tmux new-session -d -s ccstream-run "cd $(pwd) && GITHUB_TOKEN=\"\$(gh auth token)\" node src/cli/main.ts run 2>&1 | tee -a $log"
  for _ in $(seq 1 60); do
    if tail -n "+$start" "$log" | grep -q "gate:"; then
      tail -n "+$start" "$log" | grep "gate:"
      node src/cli/main.ts status
      return 0
    fi
    sleep 1
  done
  echo "pipeline did not report its gate within 60 s" >&2
  exit 1
}

case "$what" in
  web) deploy_web ;;
  core) deploy_core ;;
  all) deploy_core; deploy_web ;;
  *) echo "usage: $0 web|core|all" >&2; exit 2 ;;
esac
