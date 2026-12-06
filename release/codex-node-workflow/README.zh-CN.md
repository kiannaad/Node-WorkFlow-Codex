# Node Workflow：Codex 本地节点工作台

中文说明与 [仓库首页](README.md) 保持一致。

把 Codex 会话展开成可交互的树状画布，沿着同一条学习或工作路径继续对话，也可以从历史轮次另开分支。支持 **Codex Desktop 内嵌页面**和**本地浏览器**两种方式。

当前版本：**0.1.50**。运行环境：**Windows、Node.js 24+、Codex CLI**。这是社区插件，不是 OpenAI 官方产品。

[English](README.en.md) · [架构说明](docs/architecture.md) · [变更记录](CHANGELOG.md) · [安全说明](SECURITY.md)

![节点工作台示例界面，使用合成演示数据](docs/images/workbench.png)

## 可以做什么

- **内置使用说明**：页面顶部可随时打开概念与操作指南，解释根会话、轮次节点和分支，以及哪些操作会影响真实 Codex 聊天。
- **按树管理会话**：左侧展示根会话，点击加载整棵树，也可单独选择分支；支持搜索、右键重命名与归档。
- **减少多余会话**：从最新已结束轮次继续回复时复用原会话；从历史节点或勾选“强制新建独立分支”时才创建新会话。
- **先看到节点，再后台创建**：提交后先在画布显示临时节点和进度，后台返回后替换为真实节点；异常时保留提示，“检查结果”不会重新创建会话。
- **阅读最终回答**：侧栏只展示所选轮次的最终内容，支持 Markdown、表格和 Mermaid；图表可以单独放大和平移。
- **引用技能和插件**：输入 `/` 搜索技能，输入 `@` 搜索技能或已启用插件；支持滚动候选、键盘选择和引用高亮，并发送原生结构化引用。
- **发送本机附件**：支持文件、图片和视频；图片作为图片输入，其它附件以本机文件路径提供给 Codex。
- **连接 Desktop 工作流**：切换已有工作区、调整模型，在 Desktop 中打开节点对应的原始聊天。
- **调整画布与阅读空间**：侧栏可横向拖宽或收起，节点可拖动、自动排布，视角可保存；加载时使用局部骨架屏与画布加载提示。

会话仍保存在原有 Codex 环境中，画布标题、摘要和位置另存于 Codex 数据目录的 `node-workflow` 子目录。插件升级不会自动删除、合并或归档已有会话；创建、分叉、重命名和归档等操作会影响真实会话。模型调用沿用你的 Codex 配置和通常的使用费用。

## 安装

仓库已包含编译后的 `release/codex-node-workflow`，正常使用无需执行 `npm install`。

```powershell
codex plugin marketplace add https://github.com/kiannaad/Node-WorkFlow-Codex.git
codex plugin add codex-node-workflow@node-workflow
```

安装后完整退出并重新打开 Codex。若 Desktop 支持 MCP Apps 全局入口，可从插件或应用入口打开 **Node Workflow**，无需发送聊天消息。入口位置取决于 Desktop 版本，插件不修改 Desktop 可执行文件。

如果 CLI 不支持直接添加 Git 地址，可先克隆，再添加本地绝对路径：

```powershell
git clone https://github.com/kiannaad/Node-WorkFlow-Codex.git
codex plugin marketplace add "C:\项目\Node-WorkFlow-Codex"
codex plugin add codex-node-workflow@node-workflow
```

浏览器模式下，在当前工作区让 Codex“打开节点工作台”，或调用 `open_node_workflow` 并传入工作区绝对路径。

## 常用操作

1. 选择工作区，再从左侧选择根会话或分支。
2. 点击节点，在右侧阅读最终回答。
3. 点击节点的 `＋` 继续对话；需要独立分支时勾选“强制新建独立分支”。
4. 在提问框用 `/`、`@` 选择引用，拖入附件，使用按钮或 `Ctrl/Cmd + Enter` 发送。
5. 创建中可以继续移动画布和操作侧栏。遇到结果未确认，先点“检查结果”或检查会话列表，避免重复提交。

高亮只表示引用已识别，不表示模型已经执行。Desktop 专属的 `/状态`、`/用量` 等界面命令不在插件中执行。

临时节点和附件草稿保存在当前页面内，刷新前请确认后台结果。创建记录是服务端内存缓存；服务重启或记录过期后无法凭原请求恢复结果时，插件会提示先检查会话列表，不会自动重新创建。

## 工作区与配置

工作区来自 Codex 原生 `project/list`，按原生顺序显示有效目录；不把历史活动目录额外加入下拉框。首次选择第一个有效工作区，之后恢复上次有效选择。只有原生方法不受支持时，才回退读取旧版项目配置。

| 环境变量 | 用途 |
| --- | --- |
| `CODEX_CLI_PATH` | 可选：指定 `codex.cmd` 或 `codex.exe` 的绝对路径；未设置时从 PATH 查找。 |
| `CODEX_HOME` | 可选：指定 Codex 数据目录，默认 `~/.codex`。 |

找不到工作区时，请先在 Codex 中创建或打开有效的本地项目。

## 懒加载与性能

浏览器版按需加载输入框、回答面板、审批面板和 Mermaid；技能与插件目录在输入引用符号后才读取。临时节点在可见区域绘制后才开始附件读取和对话创建。

Desktop 为兼容 MCP iframe 仍采用内联单包，按需挂载组件和读取数据，不等于已经拆小其下载体积。测试中的包体积或独立服务耗时不代表整个 Desktop 的启动、退出或生成速度。

## 开发与验证

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run notices
npm run package
npm run check:package
npm run test:ui
```

`npm run dev:web` 只启动前端，不包含带认证的后端。开发真实会话应使用完整插件；自动化界面检查使用模拟接口，说明见[测试文档](docs/testing.md)。

实现细节：[退出链路](docs/shutdown.md)、[提问框补全](docs/composer-commands.md)、[续写与分支](docs/node-continuation.md)、[创建预览与懒加载](docs/optimistic-creation.md)。

## 当前限制

- 当前支持 Windows；Linux/macOS 尚未适配启动与文件打开逻辑。
- 依赖实验性的 Codex App Server 接口与 Desktop MCP Apps 能力，宿主升级可能需要适配。开发环境曾验证 CLI `0.173.0-alpha.4.1`，不保证所有版本行为一致。
- 附件以本机路径提供，并不代表插件可以原生解码所有视频和文档格式。
- 请求去重和结果缓存不能提供跨进程重启的永久、全局“恰好一次”保证；不确定时先检查现有会话。
- Desktop 本身退出期间重开窗口的连接异常，不由插件版本声明修复。
- 自动化界面检查与真实客户端验收分开记录，不把模拟接口通过等同于模型实际执行成功。

## 许可证与素材

项目采用 [MIT](LICENSE)，第三方依赖保留各自许可证，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。加载少女素材为本项目 AI 生成图，动画由 CSS 实现。
