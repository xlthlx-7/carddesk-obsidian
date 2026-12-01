# 接页 Carddesk 0.5.0 安装说明

## 下载与新安装

1. 从 https://github.com/xlthlx-7/carddesk-obsidian/releases/tag/v0.5.0 下载 `carddesk-plugin-0.5.0.zip`。不要将 GitHub 自动生成的 Source code ZIP 当作插件安装包。
2. 解压得到 `carddesk` 文件夹，里面有 `main.js`、`manifest.json`、`styles.css`。
3. 将该文件夹放入 `<Vault>/.obsidian/plugins/`，最终路径应为 `<Vault>/.obsidian/plugins/carddesk/main.js`，避免套两层 carddesk。
4. Obsidian → 设置 → 第三方插件，按宿主提示信任该库并关闭受限模式，刷新或重启后启用“接页 Carddesk”。macOS 可按 Command+Shift+. 显示隐藏文件夹。
5. 打开一篇有 Markdown 内链的笔记，Command+P / Ctrl+P 执行“渐进阅读当前笔记”。点击链接原地展开，再次点击收起。

最低声明 Obsidian 1.8.7，仅桌面版；本机验收主要为 macOS / Obsidian 1.15.1，Windows/Linux 宿主尚未完成完整验证。插件尚未上架社区市场。

## 从旧版升级

- 先备份整个 Vault，尤其是 `.obsidian/plugins/carddesk/data.json`、`Carddesk/` 任务目录及材料、卡片文件。
- 禁用插件，只替换 `main.js`、`manifest.json`、`styles.css` 三个程序文件，保留 `data.json` 和库内所有任务、笔记。不要直接删除整个旧插件文件夹。
- 启用或正常退出重启 Obsidian；已有 AI 服务配置保持，不自动切换提供商。阅读路径、聊天与任务按原库保存。
- 新任务格式无法由旧版本完整继续，降级前保留完整备份。多库用户可从设置中的“多库安装与更新”预览并更新其他库；目标库仍需自行启用或重开。

## 首次试用

可选下载 `carddesk-example-vault-0.5.0.zip`，解压到独立测试库根目录。打开 `P0/A.md` 或 `Acceptance/入口.md`，执行“渐进阅读当前笔记”。示例均为原创，未包含个人材料、登录状态、API Key 或任务结果。

基础阅读不需要 AI。要使用聊天或拆卡，在“设置 → 接页 Carddesk → AI 服务”选择 OpenAI 官方 API 或 OpenAI 兼容接口，填写你自己的地址、模型与 Key，测试并保存。API 调用可能计费，所选正文、聊天历史或确认后的材料会发送到当前服务。兼容接口通常填写以 /v1 结尾的 Base URL；不要填写完整的 /chat/completions 路径。旧版 Obsidian 仅支持本次运行使用密钥，1.11.4+ 支持宿主密钥存储（以实际界面能力为准）。本地 Codex 高级接入保留。

“整理材料为卡片”按准备材料、确认拆法、生成与保存推进；可先试拆样卡或直接生成，最终预览确认后才写入知识卡。“书籍 / 长文档拆卡”支持按原书章节整理；Docling 是可选本地组件，只有明确同意后才联网安装，建议预留 4 GiB 空间，不包含在插件 ZIP 中。快速整理无需该组件。AI 输出与 OCR 结果仍须核对。

## 附件与校验

- `carddesk-plugin-0.5.0.zip`：常规手动安装包。
- `carddesk-example-vault-0.5.0.zip`：可选原创示例。
- `carddesk-guides-0.5.0.zip`：安装、更新、API、材料任务、多库更新、组件与诊断指南；保留 docs 目录，解压后打开 INSTALL_0.5.0.md。
- `main.js`、`manifest.json`、`styles.css`：与 ZIP 内一致的单独程序文件。
- `RELEASE_NOTES_0.5.0.md`：更新日志与已知限制。
- `SHA256SUMS.txt`：下载文件摘要。macOS 可执行 `shasum -a 256 -c SHA256SUMS.txt`（需把所列附件放在同一目录）；Linux 可用 `sha256sum -c SHA256SUMS.txt`。

产品介绍与视频：https://xlthlx-7.github.io/carddesk-obsidian/
问题反馈：https://github.com/xlthlx-7/carddesk-obsidian/issues
