#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PAUSE_FILE="$HOME/.config/invoice-rec/sync.paused"
CONTROL_SCRIPT="$SCRIPT_DIR/r2-sync-control.sh"

if [ -f "$PAUSE_FILE" ]; then
  STATUS_TEXT="当前状态：⏸️ 已暂停上传（省流量模式）"
  ACTION_BTN="恢复自动上传"
  NEXT_CMD="resume"
else
  STATUS_TEXT="当前状态：🟢 自动上传已开启（每 5 分钟同步）"
  ACTION_BTN="暂停自动上传"
  NEXT_CMD="pause"
fi

CHOICE=$(osascript -e "button returned of (display dialog \"${STATUS_TEXT}\n\n请选择操作：\" with title \"发票云同步开关\" buttons {\"取消\", \"${ACTION_BTN}\"} default button \"${ACTION_BTN}\")" 2>/dev/null || echo "取消")

if [ "$CHOICE" = "$ACTION_BTN" ]; then
  RESULT=$(bash "$CONTROL_SCRIPT" "$NEXT_CMD")
  osascript -e "display notification \"${RESULT}\" with title \"发票云同步\"" 2>/dev/null || true
fi
