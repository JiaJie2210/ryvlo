#!/bin/bash
# Ryvlo always-on launcher (invoked by the launchd agent app.ryvlo).
# Self-locating + tolerant of launchd's minimal PATH. `caffeinate -is` keeps the
# Mac awake so Ryvlo stays reachable from your phone over Tailscale. Remove the
# `caffeinate -is` prefix below if you only want Ryvlo up while the Mac is awake.

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$HERE/.." && pwd)"

# Make sure `node` is found even when launchd hands us a bare PATH.
for d in /opt/homebrew/bin /usr/local/bin "$HOME/.volta/bin" "$HOME"/.nvm/versions/node/*/bin; do
  [ -d "$d" ] && PATH="$d:$PATH"
done
export PATH
export RYVLO_SCHEDULER=1

cd "$PROJECT_DIR" || exit 1
exec caffeinate -is "$PROJECT_DIR/node_modules/.bin/next" start -p "${RYVLO_PORT:-4000}"
