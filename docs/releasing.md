# 发布 Chx MindMap

本流程核对日期：2026-10-27。目标仓库为 [chxcode/obsidian-chx-mindmap](https://github.com/chxcode/obsidian-chx-mindmap)，计划公开候选为 `1.0.2`。记录流程不表示版本已发布或社区审核已通过。

## 准备版本

检查根目录的 README、LICENSE、manifest、隐私说明、安全说明及第三方声明，并复核 [依赖安全记录](dependency-security.md)。插件 ID 为 `chx-mindmap`，原生扩展名和代码块名称为 `chxmap`，默认文件夹为 `ChxMindMap/`。移除私人路径、真实笔记、密钥、调试截图和本机产物。确保源码、锁文件和发布包来自同一提交；核对锁文件安装后构建可复现。

`manifest.json`、`package.json` 和锁文件中的版本应一致。计划版本为 `1.0.2`，最低 Obsidian 设为 `1.14.4`；该版本的原生证据来自早期私有构建，不是更名后公开候选的验证结果。`versions.json` 用插件版本映射最低应用版本；不要为未公开的历史构建虚构下载回退版本。[版本映射说明](https://docs.obsidian.md/Reference/Versions)

```sh
npm ci --ignore-scripts
npm test
npm run typecheck
npm run build
npm run check:release
```

记录本轮通过与未覆盖项目；早期私有构建 1.0.1 的原生验证不能自动算作 Chx MindMap 1.0.2 验证。至少检查安装、启停、中文编辑、保存重开与导出，并按修改范围补充检查。发布记录需如实说明未验证的 AI 请求、高级集成和移动端限制。

## GitHub Release

将源码提交并推送到目标公开仓库。创建 tag `1.0.2`，必须与 `manifest.json` 的 `version` 完全一致，不加 `v` 前缀。Release 附件单独提供本次构建的 `main.js`、`manifest.json`、`styles.css`；Chx MindMap 的样式文件不可省略。另附包含许可证及第三方声明的安装压缩包，确保单独下载的脚本也保留必要版权声明。只有源码压缩包或一个安装 ZIP 不足以供 Obsidian 直接安装。[官方发布要求](https://docs.obsidian.md/plugins/releasing/submit-plugin)

## Obsidian 社区目录

当前入口为 [community.obsidian.md](https://community.obsidian.md)，不要按旧教程向 `obsidian-releases` 提交目录 PR。

1. 使用 Obsidian 账号登录，连接仓库所有者 `chxcode` 的 GitHub 账号。
2. 在 **Plugins → New plugin** 填入仓库 URL 并选择维护者。目录读取默认分支 HEAD 的 `manifest.json`，对应版本的 GitHub Release 必须已存在。
3. 由维护者本人阅读并接受开发者政策，以及持续维护、无法维护时移交或移除的承诺；然后提交。
4. 查看自动审核结果，按反馈修复并递增版本发布。目录中选择 **Publish** 不代表错误已消除；检查最终页面是否可安装，才能宣称已上架。

账号连接与维护承诺见 [Set up and claim](https://docs.obsidian.md/community-directory/set-up-and-claim)，发布和审核细节见 [Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin)。账户登录或维护承诺需要本人操作时，应明确保留为待完成步骤，不将其记为已提交。

后续更新通过 GitHub Release 分发；需要时可在目录管理页触发 **Check for new releases**。持续保持 README 的网络、账号和费用披露与实际实现一致，并遵循 [开发者政策](https://docs.obsidian.md/community-directory/developer-policies) 和 [目录管理说明](https://docs.obsidian.md/community-directory/manage-entry)。
