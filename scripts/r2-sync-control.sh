#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CFG_DIR="$HOME/.config/invoice-rec"
PAUSE_FILE="$CFG_DIR/sync.paused"
LOG_FILE="$HOME/Library/Logs/invoice-r2-sync.log"
LABEL="com.invoicerec.r2sync"

mkdir -p "$CFG_DIR"

cmd="${1:-status}"

show_status() {
  if [ -f "$PAUSE_FILE" ]; then
    echo "⏸️  状态: 已暂停（不会自动上传，适合手机热点/流量环境）"
  else
    echo "🟢 状态: 自动同步已开启（每 5 分钟后台增量同步）"
  fi
  if [ -f "$LOG_FILE" ]; then
    echo "--- 最近 3 条同步日志 ---"
    tail -n 3 "$LOG_FILE"
  fi
}

case "$cmd" in
  pause|off|stop)
    date '+%Y-%m-%d %H:%M:%S' > "$PAUSE_FILE"
    echo "⏸️  已暂停发票自动上传（正在运行中的任务也会立即安全停止）。"
    ;;
  resume|on|start)
    rm -f "$PAUSE_FILE"
    echo "🟢 已恢复发票自动上传，正在触发一次增量同步..."
    launchctl kickstart -k "gui/$(id -u)/${LABEL}" 2>/dev/null || true
    ;;
  toggle)
    if [ -f "$PAUSE_FILE" ]; then
      rm -f "$PAUSE_FILE"
      echo "🟢 已切换为：开启自动同步"
      launchctl kickstart -k "gui/$(id -u)/${LABEL}" 2>/dev/null || true
    else
      date '+%Y-%m-%d %H:%M:%S' > "$PAUSE_FILE"
      echo "⏸️  已切换为：暂停自动同步"
    fi
    ;;
  status)
    show_status
    ;;
  *)
    echo "用法: bash $0 {status|pause|resume|toggle}"
    exit 1
    ;;
esac
