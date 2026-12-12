# Chx MindMap 思维导图

[English](README.md) | 简体中文

Chx MindMap is an independent, MIT-licensed mind map editor for desktop Obsidian. Edit and save maps locally, switch between map/outline/table views, and import or export common formats. The interface is currently Chinese. Optional AI generation uses a service you configure; core features require no Chx MindMap account or subscription.

Chx MindMap 是一个独立的 Obsidian 桌面思维导图插件，提供中文编辑界面、本地文件保存、多种布局与导入导出。基于 MIT 开源 `simple-mind-map` 引擎，配合独立实现的 Obsidian 界面、格式转换和保存层。

**1.0.6** 更新了工具栏和节点属性面板，新增「鸢尾」主题。此版本还加强了中心主题和笔记内嵌导图的保护，改进了查找替换、撤销、分栏和导出。桌面版最低要求为 **Obsidian 1.14.4**。已公开的版本可在 [GitHub Releases](https://github.com/chxcode/obsidian-chx-mindmap/releases) 查看。

[查看各版本的实机验证记录与适用范围](docs/validation.md)

## 界面预览

[打开「周末城市漫步」示例](docs/examples/weekend-walk.chxmap)。这张图使用「鸢尾」主题，另外为四条支线分别设置了节点和连线颜色。下载文件并放进测试库即可编辑。

![周末城市漫步的双向导图，四条分支用不同颜色区分，左下角是小地图](docs/screenshots/map-overview.png)

| 深色模式下的标注与标记 | 表格里的漫步清单 |
| --- | --- |
| [![深色画布中，河湾落日节点带有星标和日落提醒，右侧展开了节点属性](docs/screenshots/node-annotations.png)](docs/screenshots/node-annotations.png) | [![按出发前、沿途和回家后分组的待办清单，显示完成状态、标签与描述](docs/screenshots/task-table.png)](docs/screenshots/task-table.png) |

[查看同一张导图的深色模式](docs/screenshots/map-dark.png) · [查看漫步清单的大纲视图](docs/screenshots/outline.png)

## 安装

在「设置 → 第三方插件」中浏览社区插件，搜索 **Chx MindMap** 即可安装并启用。已安装的用户可在第三方插件设置中检查并安装更新。

如需手动安装已下载的构建，请按以下步骤操作。

1. 从 [GitHub Releases](https://github.com/chxcode/obsidian-chx-mindmap/releases) 下载同一版本的 `main.js`、`manifest.json`、`styles.css`，从 1.0.3 发布工作流起只上传这三个安装附件；请保留 `main.js` 中嵌入的许可证与第三方声明。
2. 在目标笔记库的配置目录中创建 `plugins/chx-mindmap/`（默认完整位置为 `.obsidian/plugins/chx-mindmap/`），将三个文件直接放入其中。
3. 重启 Obsidian，在「设置 → 第三方插件」里启用 **Chx MindMap**。
4. 命令面板搜索 **Chx MindMap**，执行「新建思维导图」。默认保存到笔记库的 `ChxMindMap/` 文件夹。

插件 ID 为 `chx-mindmap`，使用独立设置与文件扩展名。试用时先备份重要导图；完整备份优先保留 `.chxmap` 原生文件。

## 使用

- 双击节点编辑；`Tab` 添加子节点，`Enter` 添加同级；拖动调整层级。
- 未选中节点时，工具栏添加子节点或同级节点以中心节点为目标；首次点击即可添加。
- 在顶部切换导图、大纲和表格。窄分栏中用「视图」下拉菜单切换。画布右下角可缩放和适应画布，点击百分比回到 100%。
- 可选 14 种布局和 8 组预设配色。新图使用「鸢尾」，打开旧图会保留原有主题。切换主题可单独撤销，选择「默认主题」可恢复跟随 Obsidian 的配色。
- 「属性」开关右侧面板。在窄分栏中，按 Esc、右击画布空白处或点 × 可收起浮动面板。选中节点后可直接添加标注气泡、标记、待办和链接。展开「节点内容」「样式」「分支工具」可编辑备注、图片、字体、颜色、编号、关联线等。
- 富文本编辑时出现 B / I / U / S、文字颜色和公式工具栏。公式使用 LaTeX。
- 「聚焦此分支」提供独立分支编辑；右侧「退出分支聚焦」回到整图。分支编辑使用隔离的撤销历史。
- 「演示」用左右方向键切换，`Esc` 退出。「填空」隐藏下划线内容，悬停或演示工具栏揭示。
- 「专注」隐藏工具栏，`Esc` 返回。「惯性拖动」切换画布滑行动效。
- 「＋ 自由树」新增独立树卡片，可拖动标题、调整右下角尺寸并选择自己的布局。每份文档最多 16 棵；不允许继续嵌套自由树。
- 顶栏「导入」选择文件后，可以导入为新图，也可以把主树插入指定节点。含自由树时会显示分支导入将跳过的数量。「导出」中的「Chx MindMap 导图（.chxmap）」可完整备份并直接在库内打开。
- 在大纲或表格点击一行后，节点操作作用于该行。普通标题可行内修改，带富文本格式或公式的标题点击后使用画布富文本编辑器。
- 搜索栏支持 Enter 找下一处、Shift+Enter 找上一处。「替换此处」只修改高亮的命中。若编辑改变了匹配位置，请重新定位。高亮和选中节点不同时，先点「选中此结果」再删除，或关闭搜索后操作原选区。
- 选区包含中心主题时，删除操作会被拦截。聚焦分支时，当前分支的根节点也受保护。
- 命令「在当前笔记插入可编辑导图代码块」插入独立的 `chxmap` 代码块。在阅读视图中编辑会自动回写。引用、提示框中的代码块或无法唯一定位的副本只读显示。需要另一张可编辑的导图时，请重新运行插入命令。
- 命令「以只读导图预览当前 Markdown」打开实时大纲预览；原文修改后刷新。
- 命令「将当前导图保存为库内静态 PNG 预览」生成图片，提供可粘贴的 `![[...png]]` 链接。

## 文件与导出

原生 `.chxmap` 是有版本标记的 JSON，保存布局、样式、节点扩展信息与自由树。用 `.chxmap` 或完整 JSON 备份整份文件。

聚焦分支时，图片和大纲默认只导出当前分支。选择「整张导图」可包含其他分支。库内 PNG 预览始终使用当前树。大纲和表格视图也可直接导出导图图片。

导入：`.chxmap`、JSON、SMM、SimpleMindMap 的 `.smm.md`、Markdown、TXT 大纲、XMind（新旧）、FreeMind、OPML、XLSX。另保留对本项目早期私有开发构建所用 `.mindweave` JSON 格式的导入；这不表示兼容 blktree 的 MindWeave 插件或其文件格式。

导出：PNG、JPG、SVG、带节点点击链接的 PDF、JSON/SMM、Markdown、TXT、XMind、FreeMind、OPML、XLSX、DOCX、Mermaid、HTML。

Markdown 的待办框会保留勾选状态。导入 XMind 时，浮动主题及其子树显示在所属主题下，导回 XMind 时恢复为浮动主题，并保留可读取的位置。XMind、FreeMind 和 OPML 导出会将库内笔记链接转换为 Obsidian 打开链接，点击链接的设备需要能访问对应的库和笔记。

跨格式导出是结构转换：XMind 等以树、文字、备注、链接、标签为主，不保证图片、特殊样式、概要、关联线在第三方格式中无损还原。XLSX 读取第一张表的大纲/缓存值，不执行公式。DOCX/HTML/Excel 是大纲呈现。图片、SVG、PDF导出当前树；自由树需使用各自工具栏导出，原生文档统一保留全部树。

## 保存与恢复

默认停止修改 800 ms 后自动保存，可在设置中调整。文字编辑框打开时，后台保存会延后并提示“文字编辑中”，不会关闭输入框或将尚未提交的文字标记为已保存；主树、自由树和代码块共用此规则。结束文字编辑后自动保存，点击「保存」则立即提交当前文字。

正常切换文件/关闭视图时会提交文字编辑框并等待保存，导出也会提交当前输入。强制退出或系统崩溃无法保证最后一次异步写入完成。

保存前原子比较磁盘内容。若遇到外部修改，原文件保持不变，生成 `.conflict-时间戳.chxmap` 副本并锁定视图；使用「重新载入当前思维导图（冲突后使用）」继续。

若导图超过 16 MiB，插件会把完整编辑内容写入源文件同目录的 `<文件名>.recovery-<id>.json`，并在提示中显示路径。在当前导图减少大图片后可再次保存；已关闭导图时，可用文本编辑器减小恢复 JSON 再导入。笔记中的可编辑导图代码块使用相同的恢复方式。

每个文件保留至多 20 份、约 20 MiB 文档文本的本地历史，位于插件目录 `history/`。历史按文件路径索引，重命名前的历史不会自动搬到新路径。卸载前如需保留历史，请备份插件 `history` 目录。

导入有大小、深度、节点数量、解压体积限制。渲染会过滤危险 HTML/URL，并默认不加载远程图片；原生文档保留未修改的原始字段。远程图片不会出现在图像导出中，建议先使用本地 PNG/JPEG/WebP/GIF。SimpleMindMap 导入文件中的 Vault 图片路径暂不自动迁移或打包，导入后的资源请检查。

## 隐私、网络与可选 AI

核心编辑、保存、历史记录和格式转换在本地运行，无需 Chx MindMap 账号或付费订阅。插件不包含分析、遥测或广告，也不读取其他插件保存的凭证。

AI 生成是可选功能。默认服务地址为 `https://api.openai.com/v1`，可改为用户选择的 OpenAI 兼容服务。只有点击「AI 生成分支」并提交主题，才向该地址的 `/chat/completions` 发送请求：内容包括输入主题、所选模型、用于生成 Markdown 大纲的固定系统指令和 `temperature: 0.5`；若填写了会话密钥，会通过 `Authorization: Bearer …` 请求头发送。当前笔记、整张导图和历史不会自动附加。服务地址和模型保存在插件设置中；API Key 只保存在当前插件会话内存，重载后需重新输入。第三方 AI 服务可能要求注册账号、提供密钥并按其规则收费；其数据处理规则由所选服务提供方决定。真实 AI 服务尚未完成端到端验证。

用户选择导入文件或添加图片时，插件会读取所选的本地文件，可能位于笔记库以外。明确导出时会通过本机下载机制保存文件，保存位置由 Obsidian／系统设置决定；「库内静态 PNG 预览」写入笔记库。复制、剪切、粘贴及「复制链接」操作会访问系统剪贴板。点击外部节点链接会交给浏览器或相应应用打开。详细数据范围与删除方式见 [隐私说明](PRIVACY.md)。

## 已验证与限制

**1.0.6** 在 macOS 的 Obsidian 1.15.1 独立库中通过 10 组原生验收，另通过 107 项 Node 测试和 67 项浏览器检查。浅色和深色模式分别覆盖了 7 种分栏宽度。多设备同步、复杂多窗口操作和真实云端 AI 服务仍待验证。历次版本的测试范围见 [验证记录](docs/validation.md)。

当前 `.chxmap` 内部链接可打开笔记，尚不提供完整的 Obsidian 反向链接索引或全库正文搜索。代码块使用独立的 `chxmap` 名称。公式导出、复杂字体、大图性能和跨平台兼容需要更多样本验证。

依赖审计仍有 **2 条低危软件包记录**，对应同一条 Quill 上游公告；本轮扫描未报告中危、高危或严重项。这不代表没有漏洞，详见 [依赖安全记录](docs/dependency-security.md)。

## 从源码构建

```sh
npm ci --ignore-scripts
npm test
npm run typecheck
npm run lint
npm run build
npm run check:release
```

产物位于 `dist/`。浏览器验证页面位于 `tests/browser.html`，可用以下命令生成验证资源，再通过本机 HTTP 服务打开：

```sh
npm run build:browser
python3 -m http.server 8000 --bind 127.0.0.1
```

浏览器验证页面为 `http://127.0.0.1:8000/tests/browser.html`。发布与社区目录提交步骤见 [发布说明](docs/releasing.md)。问题与建议可提交到 [Issues](https://github.com/chxcode/obsidian-chx-mindmap/issues)；安全问题请遵循 [安全报告说明](SECURITY.md)。

## 许可证与来源

本项目自身代码采用 [MIT 许可证](LICENSE)。导图渲染基于 MindMap Team 的 [simple-mind-map](https://github.com/wanglin2/mind-map)（MIT，当前使用 `0.14.0-fix.3`）；完整依赖版权与许可见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。发布包应随附这些声明。

Chx MindMap 使用 npm 发布的 MIT 开源引擎；Obsidian 集成、界面、格式适配和保存协调层独立实现，开发过程中使用了 AI 编程辅助。公开的 SimpleMindMap 功能说明曾用于需求对照，详见 [功能对照记录](docs/feature-matrix.md) 和 [项目来源](docs/provenance.md)。本项目不使用商业插件的代码、资源、激活机制或凭证，与 Obsidian、SimpleMindMap 及其他名为 MindWeave 的项目（包括 blktree 的插件）没有隶属、合作或认可关系。
