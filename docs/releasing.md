# 发布 Chx MindMap

核对日期：2026-10-27。仓库为 [chxcode/obsidian-chx-mindmap](https://github.com/chxcode/obsidian-chx-mindmap)，本流程适用于 **1.0.3**。1.0.2 的社区审核状态为 Failed；实际发布、构建证明和社区复审状态以 GitHub Release 与社区条目为准。

## 准备版本

核对 README 两种语言、LICENSE、manifest、隐私说明、安全说明、[审核整改记录](review-remediation.md) 和 [依赖安全记录](dependency-security.md)。移除私人路径、真实笔记、密钥、调试截图和本机产物。插件 ID 为 `chx-mindmap`，原生扩展名和代码块名称为 `chxmap`，默认文件夹为 `ChxMindMap/`。

`manifest.json`、`package.json` 和锁文件中的版本须一致；1.0.3 候选的最低应用版本为 `1.14.4`。`versions.json` 记录版本与最低应用版本的映射，不为未公开构建虚构下载回退版本。[版本映射说明](https://docs.obsidian.md/Reference/Versions)

```sh
npm ci --ignore-scripts
npm test
npm run typecheck
npm run lint
npm run build
npm run check:release
```

按修改范围运行浏览器和必要的原生检查，记录本轮结果。历史 1.0.2 的 82 项 Node 测试与 23 组浏览器检查、以及早期私有 1.0.1 的原生实机检查，都不能自动计入 1.0.3。保留未验证的 AI 请求、高级原生集成与移动端限制。

维护本次版本的 `docs/release-notes.md`，让发布说明准确反映最终修复、检查结果和剩余问题。

## 由 tag 触发 GitHub Release

[发布工作流](../.github/workflows/release.yml) 监听形如 `1.0.3` 的版本 tag。源码和发布说明准备完成后，将对应提交推送到公开仓库，再创建并推送 tag **`1.0.3`**。tag 必须与 `manifest.json` 中的版本完全一致，不加 `v` 前缀。推送 tag 会触发公开发布，请在推送前完成发布检查。

工作流使用固定提交版本的 GitHub 官方 Actions，并依次执行：

1. 检出该 tag，配置 Node.js 22，用锁文件安装依赖。
2. 校验 tag 与 manifest 版本一致。
3. 运行单元测试、类型检查、ESLint、构建和发布资产检查。
4. 通过官方 `actions/attest` 为 `dist/main.js`、`dist/manifest.json`、`dist/styles.css` 生成构建来源证明。
5. 使用 `docs/release-notes.md` 创建 GitHub Release，只上传这三个安装文件。

工作流代码存在不代表它已成功运行，也不代表资产已经获得证明。发布后应检查运行结论、三个附件与构建证明，记录实际 Release 链接。ESLint 的成功退出也不代表没有 warning；当前本地结果需按 [审核整改记录](review-remediation.md) 如实披露。

1.0.3 起不把本地安装 ZIP、源码 ZIP、截图等作为额外 Release 附件上传；GitHub 自动生成的源码下载入口不属于手动上传附件。旧 1.0.2 Release 的附件保持不变。本地交付 ZIP 可单独保留，但不参与此发布工作流。必需的许可证和第三方声明嵌入安装脚本，并由发布检查验证。Obsidian 的安装资产要求见 [官方提交说明](https://docs.obsidian.md/plugins/releasing/submit-plugin)。

## 社区目录复审

当前入口为 [community.obsidian.md](https://community.obsidian.md)，不用旧的 `obsidian-releases` 目录 PR 流程。1.0.2 已有审核记录，后续应在现有条目中检查新版本，无需另建重复插件。

1. 使用已连接 GitHub 仓库所有者账号的 Obsidian 账号进入目录管理页。
2. 确认默认分支 HEAD 的 manifest 和已发布 Release 对应新版本。
3. 必要时选择 **Check for new releases**，等待并读取新的自动审核结果。
4. 按新结果处理阻断项；仅在目录实际可安装时宣称已上架。选择 **Publish**、GitHub CI 成功或本地 ESLint 零错误，都不能代替社区复审结论。

首次账号连接和维护承诺见 [Set up and claim](https://docs.obsidian.md/community-directory/set-up-and-claim)；版本管理见 [目录管理说明](https://docs.obsidian.md/community-directory/manage-entry)。持续保持网络、账号和费用披露与实现一致，并遵循 [开发者政策](https://docs.obsidian.md/community-directory/developer-policies)。
