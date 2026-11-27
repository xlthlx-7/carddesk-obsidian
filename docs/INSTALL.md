# 安装与操作

插件尚未上架社区市场。最低 Obsidian 1.8.7，已实测 macOS 1.9.14；其他平台尚未完成验证。

本文同时保留0.4.0发布包操作；当前0.5.0开发构建的命令名称与入口见文末。

## 从源码构建

需要 Node.js 20+ 和 npm；首次安装开发依赖需要联网。Python 3 只用于打包。

```sh
npm ci
npm test
npm run build
python3 scripts/package.py
```

输出 `dist/carddesk/` 中的 main.js、manifest.json、styles.css 及两个 ZIP。

## 安装与阅读

1. 创建独立的 Obsidian 测试库。
2. 将三个程序文件复制到 `<测试库>/.obsidian/plugins/carddesk/`。macOS 用 Command+Shift+. 显示隐藏目录。
3. 将 `fixtures/vault/` 的内容复制到测试库根目录，或将示例 ZIP 解压到根目录。
4. 设置 → 第三方插件中关闭受限模式，刷新或重启后启用“接页 Carddesk”。
5. 原生打开 `P0/A.md`，Command+P / Ctrl+P 执行“以接页渐进阅读当前笔记”。
6. 点击 A→B、A→C，再分别展开 D，检查多分支。再次点击内链或“收起”关闭分支；“返回上层”保留分支并聚焦父卡。

命令面板可执行“继续上次阅读”“保存当前阅读路径”“打开已保存的阅读路径”和“删除已保存的阅读路径”。没有新增顶部路径按钮。

## Agent 拆卡

执行“导出 Agent 说明”，配置目录并确认预览。将导出的拆卡说明、原文路径和任务交给本地 Agent。完成后执行“检查 Agent 卡片包”，通过后打开入口。

这里是外部文件工作流，导出说明不启动批量任务；0.4.0 另有可选 Codex 聊天。PDF 提取或 OCR 由外部工具完成。可选检索须另外安装 [原项目检索工具](https://github.com/xlthlx-7/carddesk/tree/main/search)，导出说明中的检索脚本路径属于该工具项目，不属于本插件仓库。

## 升级与卸载

升级前备份库及 `.obsidian/plugins/carddesk/data.json`。禁用插件，只替换三个程序文件，保留 data.json，然后启用或重启。插件 ID 沿用 carddesk，可继续使用原版阅读路径；同一库不能同时安装两份同 ID 插件。

禁用不会删除状态。卸载时先备份 data.json，再禁用并删除插件目录，Markdown 笔记保留。恢复状态前先关闭或禁用插件，不修改运行中的 data.json。状态损坏或版本不支持时，插件会停止写入并提示；先备份，再修复或移走损坏文件。

示例为原创说明材料。`p3-invalid-path.json` 与 `p3-missing-file.json` 故意用于失败测试；有效示例 `p3-example.json` 应为 0 错误、0 警告。

## 0.4.0：聊天与转卡

0.4.0发布包支持聊天与转卡；现有0.3.4 Release保留。当前源码构建版本为0.5.0。设置 → 接页 Carddesk 中填写已登录的 Codex CLI 绝对路径，再从当前卡片执行“向 Agent 提问当前卡片”。聊天与整理会调用模型服务，并消耗账户额度；选中的正文和会话历史会被发送。

完整流程、兼容边界和失败恢复见 [聊天与转卡说明](CHAT_GUIDE.md)。导出 Agent 说明仍是独立文件工作流，不会启动批量外部任务。

0.4.0 聊天和配置保存在 data.json。降回 0.3.4 前另存该文件，旧版本保存时会移除聊天字段。

## 使用 0.4.0 发布包

在 GitHub v0.4.0 Release 下载 `carddesk-plugin-0.4.0.zip`，解压后把 `carddesk` 文件夹放入 Vault 的 `.obsidian/plugins/`。已有插件先禁用，只替换 main.js、manifest.json、styles.css，保留 data.json；更新后重新启用或正常退出重启。

首次试用建议新建独立库，将 `carddesk-example-vault-0.4.0.zip` 解压到库根目录。打开 `Acceptance/入口.md` 执行渐进阅读，或从 `P0/A.md` 检查多分支。示例包包含原创笔记，不包含已生成的回答、用户状态或 Codex 登录。核对下载文件可使用同一 Release 的 SHA256SUMS.txt。

卡片右上角铅笔进入原地编辑，对话图标发起讨论，子卡的折返箭头返回上层、向上折叠图标收起。悬停显示名称。聊天完整操作见随包 CHAT_GUIDE.md；在 GitHub 仓库阅读本安装说明时，相对文档链接有效。

## 0.5.0 开发构建

当前开发分支构建输出 `carddesk-plugin-0.5.0.zip` 和原创示例库；GitHub 已发布版本仍为 0.4.0。安装方法相同，升级前先备份程序和 data.json，只替换三个程序文件。任务及原文快照在 Vault 内，回退旧插件不删除它们，但 0.4.0 无法继续内置任务；恢复任务需要 0.5.0。完整操作见 [内置拆卡](MATERIAL_TASK_GUIDE.md)。


0.5.0使用“渐进阅读当前笔记”“整理材料为卡片”“讨论当前卡片”“继续上次阅读”“阅读记录”五个常用入口。“阅读记录”集中管理路径；导出/校验/旧卡整理放在设置的高级工具。高级快捷命令默认关闭，可在同处开启；旧命令ID保留。详见[入口精简说明](CHAT_GUIDE.md#050-入口精简)。
