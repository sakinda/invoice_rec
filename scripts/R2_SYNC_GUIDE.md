# Mac 端 iCloud 发票目录 → Cloudflare R2 自动同步指南

## 1. 安装 rclone
```bash
brew install rclone
```

## 2. 配置名为 `r2` 的 Cloudflare R2 远端
在终端运行：
```bash
rclone config
```
按以下选项依次输入：
1. `n` (New remote)
2. `name>` 输入 `r2`
3. `Storage>` 输入 `s3`
4. `provider>` 输入 `Cloudflare`
5. `env_auth>` 直接回车（默认 `false`）
6. `access_key_id>` 粘贴你的 R2 **访问密钥 ID**
7. `secret_access_key>` 粘贴你的 R2 **机密访问密钥**
8. `region>` 输入 `auto`
9. `endpoint>` 粘贴你的 R2 **终结点**（格式：`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`）
10. 其余选项一路回车保持默认，最后输入 `y` 保存、`q` 退出。

验证连通性：
```bash
rclone lsd r2:
```
若能看到 `invoices` 存储桶即配置成功。

## 3. 首次手动测试同步
```bash
bash scripts/sync-icloud-r2.sh
```

## 4. 安装 macOS 后台每 5 分钟静默自动同步
```bash
bash scripts/install-r2-sync-agent.sh
```
- 查看实时同步日志：`tail -f ~/Library/Logs/invoice-r2-sync.log`
- 如需卸载定时任务：`bash scripts/install-r2-sync-agent.sh --uninstall`
