# 智能发票解析归档与云端看板 (Invoice Rec AI)

基于 **Vue 3 + TypeScript + Tailwind CSS + Element Plus + Vercel Serverless + Cloudflare R2** 构建的个人财务发票全流程工具。  
支持在 PC / Mac / iOS 浏览器中完成 **多页 PDF 拆分 → Gemini 3.x 多模态语义识别 → 自动重命名与 Excel 汇总 → 一键直存 Cloudflare R2 → Mac 后台自动双向同步至 iCloud → 多端发票查看看板** 的完整闭环。

线上地址：<https://invoice-rec.vercel.app/>

---

## 一、核心功能概览

### 1. PDF 预处理与拆分
- 支持导入包含多张发票的合并扫描件 PDF，使用 `pdf.js` 渲染缩略图。
- 支持页间「剪断/合并」逻辑分组、标记忽略页、拖拽调整顺序，并由 `pdf-lib` 在浏览器内存中无损拆分。

### 2. Gemini 3.x 多模态语义识别与提速
- **支持模型**：
  - `⚡ gemini-3.5-flash-lite`（默认首选，500 RPD 高吞吐极速）
  - `🍃 gemini-3.1-flash-lite`（高频低成本）
  - `🌟 gemini-3.8-flash`（深度推理，已开启 `LOW` 思考级别降低首字延迟与 90s 超时防护）
- **多 API Key 轮替**：支持英文逗号分隔填入多个 Key，遇 429 自动冷却并切换下一个 Key。
- **自定义并发识别数量**：在「设置」中可调 `1 ~ 10` 并发（Worker Pool 调度），批量识别效率成倍提升。
- **多候选备选方案**：公司名、用途、精简用途均提供最多 5 个 AI 备选方案下拉点选。
- **精简用途（`purpose_short`）48 字符上限与超限协商**：超出 48 字符绝不静默截断，自动弹出协商修改方案（含 AI 一键浓缩）；输入框聚焦时自动展开全文方便编辑。
- **AI 经验规则沉淀**：手动修正的字段可一键沉淀为公司级经验规则，支持多端导入审查与防覆盖合并。

### 3. 命名导出与一键直存 Cloudflare R2
- **重命名模板**：支持拖拽调整字段顺序、切换分隔符（空格 / 下划线，持久化至 `localStorage`，首次默认空格）；发票号自动包裹中括号 `[ ]`（如 `Facture(Richelieu) La Fourchett 2026-08-11 [fr-I-000724922] 订位 2026-07 672.01 EUROS.pdf`）。
- **9 列 Excel 汇总表**：包含项目分类、公司名称、发票日期、发票号&精简用途、总金额、货币单位（`EUR` 自动转 `EUROS`）、TVA、完整 PDF 文件名（第 8 列与导出的 PDF 完全一致）、完整用途（第 9 列）。
- **一键直存 Cloudflare R2（支持自动追加合并 Excel）**：识别完成后，在导出区点击 **「☁️ 保存到 Cloudflare R2」**，选择已有目录或新建子目录（默认按发票日期智能推荐如 `发票 2026-12`），勾选 PDF 与 Excel 即可通过预签名 `PUT` 链接直传云端。若目标目录下已存在 `.xlsx` 文件，默认启用 **「追加合并到已有 Excel」**（保留唯一标题行、自动去重、可选按日期升序），分批识别（如 5+3+2 张）也能始终保持 1 份完整总表。
- **多 Excel 合并工具**：导出区与发票看板顶部均提供 **「合并 Excel」** 入口，支持从本地多选或从 Cloudflare R2 勾选多份 `.xlsx` 一键合并（自动去重 + 可选日期排序），合并结果可直接下载到本地或存回 R2（原分散文件保持不动）。

### 4. 多端发票查看看板（PC 分屏 / iOS 移动端抽屉）
- **访问保护**：通过 Vercel 环境变量 `DASHBOARD_PASSWORD` 鉴权，首次输入后记忆在本机浏览器，支持随时点击「锁定」退出。
- **目录浏览**：按 iCloud 原生目录结构树状展示（年份目录按最新优先排列），支持 PDF / 图片 / Excel 徽标区分、实时文件名搜索过滤、全部展开/收起。
- **PC 端**：左侧常驻目录树，右侧展示 PDF（默认浏览器原生阅读器，支持选字/打印，可随时切换 PDF.js）、图片或 Excel 下载卡片。
- **移动端 / iOS 端**：未选发票时全屏展示目录；点开后主界面全屏展示内容（PDF 自动切换为内置 `pdf.js` 多页连续滚动 + 缩放控制，解决 iOS Safari 原生 `iframe` 无法翻页的痛点），左上角提供 **← 返回目录** 按钮，右侧提供 **☰ 目录** 按钮随时唤出左侧抽屉。

### 5. 全局「大字体模式」
- 在「设置」页新增 **界面字体大小** 选项（**默认字体** / **大字体模式**），即时生效并持久化至 `localStorage`，同步放大看板目录、处理表格、设置页与底部导航栏文字。

---

## 二、如何设置 Cloudflare R2 与 Vercel 环境变量

### 1. 创建私有 R2 存储桶
1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/) → 进入左侧 **R2 Object Storage（对象存储）**。
2. 点击 **Create bucket**，名称填 `invoices`（位置选 Automatic 或 WEUR，存储类保持 Standard）。
3. ⚠️ **不要开启** 公共开发 URL（保持存储桶完全私有）。

### 2. 配置存储桶 CORS 策略（必须包含 `PUT`）
进入 `invoices` 存储桶 → **Settings（设置）** → **CORS Policy** → 编辑并粘贴以下 JSON（`GET/HEAD` 供 iOS PDF.js 预览，`PUT` 供网页直传发票）：
```json
[
  {
    "AllowedOrigins": [
      "https://invoice-rec.vercel.app",
      "http://localhost:5173"
    ],
    "AllowedMethods": [
      "GET",
      "HEAD",
      "PUT"
    ],
    "AllowedHeaders": [
      "*"
    ],
    "ExposeHeaders": [
      "ETag",
      "Content-Length",
      "Content-Type",
      "Accept-Ranges",
      "Content-Range"
    ],
    "MaxAgeSeconds": 3600
  }
]
```

### 3. 创建 R2 API 令牌（S3 兼容凭证）
1. 回到 **R2 概览页** → **Manage R2 API Tokens** → **Create Account API Token**。
2. 权限选择 **「对象读和写」**，指定存储桶选择 **「仅应用于特定存储桶 → `invoices`」**，TTL 选 **「永久」**，IP 筛选留空。
3. 创建后妥善保存页面下半部分 **「为 S3 客户端使用以下凭据」** 中的 3 项信息（仅显示一次）：
   - **Access Key ID（访问密钥 ID）**
   - **Secret Access Key（机密访问密钥）**
   - **Endpoint（终结点）**：`https://<32位ACCOUNT_ID>.r2.cloudflarestorage.com`

### 4. 在 Vercel 配置 5 个环境变量
进入 Vercel 控制台 → 选中本项目 → **Settings → Environment Variables**，添加以下 5 项（勾选 Production & Preview）：

| Variable Name（变量名） | 说明 |
| :--- | :--- |
| `R2_ACCOUNT_ID` | 终结点中 `https://` 与 `.r2.cloudflarestorage.com` 中间的 **32 位字符** |
| `R2_ACCESS_KEY_ID` | R2 访问密钥 ID |
| `R2_SECRET_ACCESS_KEY` | R2 机密访问密钥 |
| `R2_BUCKET_NAME` | 存储桶名称（如 `invoices`） |
| `DASHBOARD_PASSWORD` | 你自定义的发票看板与云端上传访问口令 |

> ⚠️ 添加或修改环境变量后，请到 **Deployments** 页面对最新一次部署点 **`···` → Redeploy** 使其生效。

---

## 三、Mac 端 iCloud ↔ Cloudflare R2 智能双向同步

Mac 端同步脚本（`scripts/sync-icloud-r2.mjs`）直接复用项目内置的 Node.js 与 `@aws-sdk/client-s3`，无需额外安装第三方同步软件，并具备以下特性：
- **智能双向同步**：通过本机状态快照 `~/.config/invoice-rec/sync-state.json` 区分变更来源：
  - **网页刚存入 R2 的新发票/Excel** → 自动下载到本地 `/Users/user/Library/Mobile Documents/com~apple~CloudDocs/发票` 对应目录（自动创建子文件夹，随后自动同步到 iPhone/iPad）；
  - **本地新增/修改的文件** → 自动增量上传至 R2；
  - **本地主动删除的旧文件** → 仅清理此前已同步过的旧副本，**绝不误删网页刚保存的新发票**。
- **iCloud 仅云端文件省硬盘机制**：针对 macOS iCloud「优化储存空间」中仅存云端（`dataless`，占 0 磁盘块）的历史文件，上传前自动调用 `brctl download` 临时下载，上传 R2 后立即在 `finally` 中调用 `brctl evict` 释放回云端，不额外占用 Mac 硬盘；已同步且大小一致的云端文件后续直接跳过，不会重复下载。
- **单实例进程锁**：自动防止定时任务重叠执行。

### 1. 配置本机私有 R2 凭证
在 Mac 本机创建 `~/.config/invoice-rec/r2.json`（权限设为 `600`，仅本机可读，切勿提交到 Git）：
```json
{
  "endpoint": "https://<32位ACCOUNT_ID>.r2.cloudflarestorage.com",
  "accessKeyId": "<你的 Access Key ID>",
  "secretAccessKey": "<你的 Secret Access Key>",
  "bucketName": "invoices"
}
```

### 2. 安装 / 卸载每 5 分钟后台定时任务（macOS `launchd`）
```bash
# 安装并启动后台定时同步（每 300 秒执行一次）
bash scripts/install-r2-sync-agent.sh

# 手动立即执行一次同步
node scripts/sync-icloud-r2.mjs

# 卸载后台定时任务
bash scripts/install-r2-sync-agent.sh --uninstall
```

---

## 四、如何设置开启 / 关闭文件上传（省流量模式）

当你使用**手机热点 / 移动流量**上网时，可以随时一键暂停同步；即使同步正在进行中，暂停后也会在当前文件处理完毕后**立即安全刹停**并回收已临时下载的云端文件，绝不偷跑流量。

### 方式 1：双击 macOS 原生弹窗开关（推荐）
在 Finder 中双击项目目录下的：
```text
scripts/切换发票云同步.command
```
弹出 macOS 原生对话框，显示当前状态（`🟢 自动上传已开启` 或 `⏸️ 已暂停上传`），点击按钮即可一键切换（可右键制作替身放到桌面或程序坞）。

### 方式 2：终端命令控制
```bash
# 立即暂停上传（省流量模式，生成 ~/.config/invoice-rec/sync.paused）
bash scripts/r2-sync-control.sh pause

# 恢复自动上传（并立即触发一次双向增量同步）
bash scripts/r2-sync-control.sh resume

# 一键切换开启/暂停状态
bash scripts/r2-sync-control.sh toggle

# 查看当前开关状态与最近同步日志
bash scripts/r2-sync-control.sh status
```

---

## 五、查看同步日志、实时进度与云端回收数量

```bash
# 实时查看上传/下载进度、已释放回云端（brctl evict）数量与跳过统计
tail -f ~/Library/Logs/invoice-r2-sync.log
```

日志中会清晰展示每轮双向同步的：
- `下载 X 个`（网页刚存入 R2 并拉回本地 iCloud 的文件数）
- `上传 Y 个（已释放回云端 Z 个）`（本地同步到 R2 的文件数及通过 `brctl evict` 释放磁盘空间的数量）
- `清理`、`未变更`、`失败/暂跳过` 统计

---

## 六、本地开发与安全约定

### 本地开发命令
```bash
npm install
npm run dev        # 启动本地开发服务器
npm run typecheck  # TypeScript 类型检查（vue-tsc）
npm run build      # 生产环境打包
```

### 安全与隐私约定
- **零密钥硬编码**：Gemini API Key 仅存放在浏览器 `localStorage`；Cloudflare R2 密钥仅存放在 Vercel 环境变量与 Mac 本机 `~/.config/invoice-rec/r2.json`（权限 `600`）。
- **Git 忽略保护**：`.gitignore` 已屏蔽 `cloudflare_token`、`.env`、`.env.*`、`.DS_Store` 等本地敏感/系统文件。
