#!/bin/bash
# Remove the Ryvlo always-on launchd agent.
set -uo pipefail
LABEL="app.ryvlo"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UID_NUM="$(id -u)"

launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
rm -f "$PLIST"
echo "✅ Ryvlo autostart removed. (Running server, if any, was stopped.)"
echo "   Restart manually with: npm run ryvlo"
