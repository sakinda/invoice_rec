# 项目长期开发规则（Invoice Rec AI）

## UI 设计规范（强制遵循）

在本项目开发、调整任何页面、弹窗、卡片或交互组件时，**必须严格遵守** [`docs/UI_DESIGN_GUIDE.md`](./docs/UI_DESIGN_GUIDE.md) 中的 UI 设计规范：

1. **保持极简，拒绝冗余文案**：标题、按钮、标签已清晰表达功能时，不额外添加多余说明文字；仅在防错或异常提示时用一句话点明。
2. **字体清晰易读**：正文、文件名、表单与路径字号不低于 `14px–15px`，数字使用 `tabular-nums`，布局必须兼容设置页的全局「大字体模式」（`html.rf-font-large`）。
3. **严格基线对齐**：键值信息区采用 Grid + `items-baseline` 对齐；顶栏标题（含计数）与操作按钮强制单行不折行（`flex-nowrap`），低频按钮收纳进 `⋯` 下拉菜单。
4. **低饱和克制配色**：仅使用黑白灰中性色（`--rf-surface*` / `--rf-text*` / `--rf-border`）+ 唯一主题蓝（`--rf-accent`），同一视图最多 1 个主色按钮，避免多色横幅或徽标分散注意力。
5. **移动端 iOS 原生手感**：未缩放页面时严禁出现横向滚动（`overflow-x: clip`、`min-w-0`、深层缩进封顶），底部栏适配 `env(safe-area-inset-bottom)`。

> 新增或修改 UI 前，先对照 [`docs/UI_DESIGN_GUIDE.md`](./docs/UI_DESIGN_GUIDE.md) 末尾的自检清单逐项核对。
