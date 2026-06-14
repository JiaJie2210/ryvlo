#!/bin/bash
# Install Ryvlo as an always-on launchd agent: starts now, on every login, and
# restarts if it crashes. Run once:  bash scripts/install-autostart.sh
# Reverse with: bash scripts/uninstall-autostart.sh
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="app.ryvlo"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UID_NUM="$(id -u)"
NODE_BIN="$(dirname "$(command -v node)")"

mkdir -p "$PROJECT_DIR/data/logs" "$HOME/Library/LaunchAgents"
chmod +x "$PROJECT_DIR/scripts/run-ryvlo.sh"

echo "→ Building Ryvlo (production)…"
( cd "$PROJECT_DIR" && npm run build >/dev/null )

echo "→ Writing launchd agent → $PLIST"
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$PROJECT_DIR/scripts/run-ryvlo.sh</string></array>
  <key>WorkingDirectory</key><string>$PROJECT_DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$NODE_BIN:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$PROJECT_DIR/data/logs/ryvlo.out.log</string>
  <key>StandardErrorPath</key><string>$PROJECT_DIR/data/logs/ryvlo.err.log</string>
</dict>
</plist>
PLISTEOF

echo "→ (Re)loading agent…"
launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UID_NUM" "$PLIST"
launchctl enable "gui/$UID_NUM/$LABEL" 2>/dev/null || true

echo ""
echo "✅ Ryvlo is now always-on (label: $LABEL)."
echo "   • Running at http://localhost:${RYVLO_PORT:-4000}"
echo "   • Logs: $PROJECT_DIR/data/logs/ryvlo.{out,err}.log"
echo "   • Keep your Mac logged in (not just awake) — the agent reads your Claude login from the Keychain."
echo "   • Uninstall any time: bash scripts/uninstall-autostart.sh"
