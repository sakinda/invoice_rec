#!/usr/bin/env bash
set -euo pipefail

# 确保 launchd 后台环境中可以找到 Homebrew 安装的 rclone
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

ICLOUD_INVOICE_DIR="${ICLOUD_INVOICE_DIR:-$HOME/Library/Mobile Documents/com~apple~CloudDocs/发票}"
RCLONE_REMOTE="${RCLONE_REMOTE:-r2}"
R2_BUCKET_NAME="${R2_BUCKET_NAME:-invoices}"
TARGET="${RCLONE_REMOTE}:${R2_BUCKET_NAME}"

if ! command -v rclone >/dev/null 2>&1; then
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] 错误: 未找到 rclone，请先执行 brew install rclone" >&2
  exit 1
fi

if [ ! -d "$ICLOUD_INVOICE_DIR" ]; then
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] 跳过: iCloud 发票目录不存在或尚未挂载: $ICLOUD_INVOICE_DIR" >&2
  exit 1
fi

# 安全保护：防止 iCloud 临时异常为空目录时误清空 R2 云端备份
if [ -z "$(ls -A "$ICLOUD_INVOICE_DIR" 2>/dev/null)" ]; then
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] 跳过: iCloud 发票目录当前为空，为防止误删已中止 sync" >&2
  exit 0
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] 开始同步: $ICLOUD_INVOICE_DIR -> $TARGET"

rclone sync "$ICLOUD_INVOICE_DIR" "$TARGET" \
  --exclude ".DS_Store" \
  --exclude "**/.DS_Store" \
  --exclude "._*" \
  --exclude "**/._*" \
  --exclude "*.icloud" \
  --exclude "**/*.icloud" \
  --exclude ".Trash/**" \
  --exclude "Thumbs.db" \
  --fast-list \
  --transfers 4 \
  --checkers 8 \
  --log-level INFO

echo "[$(date '+%Y-%m-%d %H:%M:%S')] 同步完成"
