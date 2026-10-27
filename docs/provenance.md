# Chx MindMap 项目来源

Chx MindMap 是独立开发的 Obsidian 桌面插件，公开仓库为 [chxcode/obsidian-chx-mindmap](https://github.com/chxcode/obsidian-chx-mindmap)。插件 ID 为 `chx-mindmap`，原生文件扩展名及可编辑代码块名称为 `chxmap`。

## 开源组件与自身代码

导图渲染使用 npm 发布的 `simple-mind-map`，当前引擎版本为 `0.14.0-fix.3`，来源是 MindMap Team 的 [wanglin2/mind-map](https://github.com/wanglin2/mind-map)，采用 MIT 许可证。使用的是该公开开源引擎，不是 SimpleMindMap 商业 Obsidian 插件的实现或安装包。

本项目的 Obsidian 集成、中文界面、格式适配、文件保存与冲突处理层独立实现。开发、测试和文档整理使用了 AI 编程辅助。公开功能说明曾作为需求对照资料，具体实现与限制见 [功能对照](feature-matrix.md)；这不构成商业插件的完整功能兼容声明。

本项目没有使用商业插件的专有代码、主题资源、激活机制或凭证。自身代码采用 [MIT 许可证](../LICENSE)；分发时须同时保留依赖的 [版权和许可声明](../THIRD_PARTY_NOTICES.txt)。依赖升级与尚存公告见 [依赖安全记录](dependency-security.md)。

## 名称与早期构建

在公开命名检索前，早期私有开发构建 1.0.1 曾使用内部暂名 MindWeave，并生成 `.mindweave` JSON 文件。公开项目更名为 **Chx MindMap**，使用独立的插件 ID、文件扩展名和仓库，避免与现有项目混淆。

`.mindweave` 导入只用于本项目早期私有构建的文件；不表示兼容 blktree 的 MindWeave 插件或其文件格式。历史原生验证对应早期私有构建，应与公开候选 1.0.2 的验证分开阅读，详见 [历史验证记录](validation.md)。

Chx MindMap 与 Obsidian、SimpleMindMap、其商业插件作者及其他名为 MindWeave 的项目没有隶属、合作或认可关系。
