#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SYNC_SCRIPT="$SCRIPT_DIR/sync-icloud-r2.sh"
LABEL="com.invoicerec.r2sync"
PLIST_PATH="$HOME/Library/LaunchAgents/${LABEL}.plist"
LOG_PATH="$HOME/Library/Logs/invoice-r2-sync.log"
BUCKET_NAME="${R2_BUCKET_NAME:-invoices}"
REMOTE_NAME="${RCLONE_REMOTE:-r2}"
INTERVAL_SECONDS="${SYNC_INTERVAL_SECONDS:-300}"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "gui/$(id -u)" "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "已卸载后台同步任务: $LABEL"
  exit 0
fi

chmod +x "$SYNC_SCRIPT"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>

  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${SYNC_SCRIPT}</string>
  </array>

  <key>EnvironmentVariables</key>
  <dict>
    <key>RCLONE_REMOTE</key>
    <string>${REMOTE_NAME}</string>
    <key>R2_BUCKET_NAME</key>
    <string>${BUCKET_NAME}</string>
  </dict>

  <key>RunAtLoad</key>
  <true/>

  <key>StartInterval</key>
  <integer>${INTERVAL_SECONDS}</integer>

  <key>StandardOutPath</key>
  <string>${LOG_PATH}</string>

  <key>StandardErrorPath</key>
  <string>${LOG_PATH}</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)" "$PLIST_PATH" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"

echo "✅ 已安装并启动 macOS 后台自动同步任务（每 ${INTERVAL_SECONDS} 秒同步一次）"
echo "   配置文件: $PLIST_PATH"
echo "   日志文件: $LOG_PATH"
echo "   查看日志: tail -f \"$LOG_PATH\""
echo "   如需卸载: bash \"$SCRIPT_DIR/install-r2-sync-agent.sh\" --uninstall"
