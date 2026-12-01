# 接页 Carddesk · Obsidian 插件

**[查看产品介绍与宣传视频](https://xlthlx-7.github.io/carddesk-obsidian/)**

当前发布版本 **0.5.0** 支持直接配置 OpenAI 官方 API / OpenAI 兼容接口，并包含插件内知识整理任务：[操作说明](docs/MATERIAL_TASK_GUIDE.md) · [开发计划](docs/PLAN_0.5.0.md)。[下载 0.5.0](https://github.com/xlthlx-7/carddesk-obsidian/releases/tag/v0.5.0) · [0.5.0 安装说明](docs/INSTALL_0.5.0.md) · [更新内容](docs/RELEASE_NOTES_0.5.0.md)。

0.4.0 已有能力：在卡片中渐进阅读，向 Codex 提问，再把有价值的回答整理为关联卡片。保持原有嵌套布局、内链原地展开、多分支、收起与返回上层。

[下载 0.5.0](https://github.com/xlthlx-7/carddesk-obsidian/releases/tag/v0.5.0) · [聊天与转卡操作说明](docs/CHAT_GUIDE.md) · [安装说明](docs/INSTALL.md) · [已知限制](docs/KNOWN_LIMITATIONS.md)

## 构建与安装

开发需要 Node.js 20+；Python 3 仅用于生成 ZIP。

```sh
npm ci
npm test
npm run build
python3 scripts/package.py
```

将 `dist/carddesk/` 的 main.js、manifest.json、styles.css 复制到测试库 `.obsidian/plugins/carddesk/`，在 Obsidian 第三方插件设置中启用接页。尚未上架社区市场，最低 Obsidian 1.8.7。

将 `fixtures/vault/` 的内容复制到独立测试库根目录。打开 `P0/A.md`，执行“渐进阅读当前笔记”；也可打开 `Chat/入口.md` 尝试聊天。

当前入口名称适用于0.5.0开发构建；0.4.0发布包保留原命令名称。五个常用命令及高级工具位置见[入口说明](docs/CHAT_GUIDE.md#050-入口精简)。

## 多库安装与更新

0.5.0开发构建在 **设置 → 接页 Carddesk → 多库安装与更新 → 选择 Vault** 中选择目标库，预览确认后只更新三个程序文件，保留各库自己的配置、聊天、阅读路径和拆卡任务。详见[多库操作说明](docs/MULTI_VAULT_INSTALL.md)。

## 阅读与路径

- 点击整卡内链原地展开，再次点击或“收起”关闭分支。
- 多条分支可以独立展开同一张卡，祖先链接返回已有卡，不无限递归。
- “返回上层”聚焦父卡并保留分支。
- Cmd/Ctrl 点击、标题/块链接、附件、外链、缺失链接沿用宿主行为。
- 命令面板可继续上次阅读；“阅读记录”集中保存、打开、重命名和删除路径。缺失卡片可就地重新关联。
- 正文变化保留分支并刷新，改名更新路径；唯一 card_id 可帮助恢复移动后的身份。

## AI 聊天与关联卡片

每张卡片右上角可直接“编辑”或“与 Agent 讨论”。编辑直接在卡片内显示完整 Markdown 文本，提供完成保存、取消、保存后原生打开和草稿恢复，阅读隐藏 sources/raw/updated 等属性；旧卡可通过命令预览、备份后整理。

在设置 → 接页 Carddesk → AI 服务填写地址、API Key、模型及新卡目录并保存，详见[API配置指南](docs/API_GUIDE.md)。本地Codex作为高级兼容方式保留。从笔记或接页执行“讨论当前卡片”，在右侧聊天。默认只发送当前卡，可明确增加已展开卡片；本会话历史也会发送至模型服务。

选取完整回复中的内容 → 整理为草稿 → 编辑和预览 → 确认创建卡片并关联。新卡标记为“对话补充，待核对”，在原卡末尾加入内链；点击后沿用渐进阅读。聊天不会自主修改笔记或自动检索。

API支持官方Responses及兼容Chat Completions，模型服务需要相应账户和连接；阅读不依赖CLI或模型。旧Codex方式验证版本为0.169.0-alpha.11.1 / macOS。完整边界、停止重试、上下文限额和登录方式见 [操作说明](docs/CHAT_GUIDE.md)。

## 内置材料拆卡

执行“整理材料为卡片”，或在笔记菜单选择“拆成知识卡片”。导入 PDF/图片/Word/幻灯片/表格/文本并核对，或粘贴 → 确认结构 → 分批生成 → 关键词候选及关系检查 → 预览确认 → 打开渐进阅读。支持停止、恢复、重复卡复用和写入冲突保护；原文与旧卡不改。可选解释卡片、原文摘录或大纲，控制颗粒度、问题范围及案例/论证保留。新建任务推荐先试拆1～2张并反馈调整，也可直接全部生成；确认样卡复用，剩余卡片顺序生成。确认拆法后锁定设置，停止和恢复不重做已保存结果。模型使用设置中的AI服务；可直接配置API，也可保留本机Codex。新导入PDF默认整份自动分批：先全局目录再逐批生成，卡片总量默认上限120、可设最高300；旧任务不迁移。完整边界和操作见[材料任务指南](docs/MATERIAL_TASK_GUIDE.md)。

[操作说明](docs/MATERIAL_TASK_GUIDE.md) · [样卡试拆计划](docs/PLAN_UX001.md) · [0.5.0 验证](docs/VALIDATION_0.5.0.md)。当前仅开发包，未发布 0.5.0 Release。

## 外部 Agent 文件协作

设置 → 接页 Carddesk → 高级工具中保留“导出 Agent 说明”“检查 Agent 卡片包”。这条工作流由用户把导出路径和原文交给外部 Agent，插件只导出和校验，不执行其批量任务。

[Agent 文件协议](docs/AGENT_CARD_PROTOCOL.md) · [可选外部检索工具](https://github.com/xlthlx-7/carddesk/tree/main/search)。检索脚本属于原项目，不包含在本插件中。

有效示例 p3-example.json 应为 0 错误、0 警告；p3-invalid-path.json 和 p3-missing-file.json 是刻意失败案例。示例均为原创，不代表模型质量评测。

## 数据与项目

阅读状态、聊天和设置位于 `.obsidian/plugins/carddesk/data.json`。升级前备份；0.3.4 的阅读状态可继续读取。降回 0.3.4 会在保存时移除聊天字段，回退前另存该文件。卸载插件不删除笔记，但删除插件目录前应备份 data.json。

项目从 [Carddesk](https://github.com/xlthlx-7/carddesk) 拆出，插件 ID 仍为 carddesk，不能在同一库同时安装两份。[来源记录](docs/PROVENANCE.md)。0.3.4 Release 保留；0.4.0 按预发布版交付，不自动合并 main。

[开发计划](docs/PLAN_0.4.0.md) · [待办](docs/TODO.md) · [测试决策日志](docs/TEST_OPTIMIZATION_LOG.md) · [开发版验证](docs/VALIDATION_0.4.0.md)


开发版提供按Vault隔离的脱敏诊断和一键故障报告：设置→接页Carddesk→导出故障报告，拆卡错误区也可导出。最近500条记录定位阶段、批次、原因及恢复方式，不包含Key、原文或完整聊天，不自动上传。见[诊断说明](docs/DIAGNOSTICS.md)。
