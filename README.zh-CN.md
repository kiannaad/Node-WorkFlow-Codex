# Codex 节点工作流

把 Codex 工作区里的真实聊天、轮次和分支整理成节点画布。面向 **Windows、Node.js 24+、Codex CLI**，社区维护，非 OpenAI 官方插件。

![演示工作台，使用虚构会话数据](docs/images/workbench.png)

## 安装

仓库已包含构建好的插件，普通使用不需要安装 npm 依赖。

```powershell
codex plugin marketplace add https://github.com/kiannaad/Node-WorkFlow-Codex.git
codex plugin add codex-node-workflow@node-workflow
```

安装后重启 Codex。支持 MCP Apps 全局入口的 Desktop 可以从插件/应用入口打开 Node Workflow；具体位置取决于宿主版本。本项目不修改 Desktop 可执行文件。

浏览器模式可以在当前工作区让 Codex“打开节点工作台”，或调用 `open_node_workflow`，传入工作区绝对路径。

## 使用

- 左侧只列出根会话；点击显示整棵树，展开后可单独勾选分支。
- 节点代表真实轮次；点击后右侧只显示最终回答，不展示推理或工具日志。
- 节点的 `+` 创建真实分支；顶部创建新根会话。
- 右键根会话可重命名、归档整棵树；右键分支可归档该分支会话。
- 可调整模型、切换已有工作区、拖宽/折叠侧栏、自动排布、在 Desktop 打开所选节点的聊天。
- 回答支持 Markdown、表格和 Mermaid，图表可单独放大、平移；文件链接用系统默认应用打开。
- 创建对话可添加文件、图片、视频。图片作为图片输入发送；其它文件以本机路径提供给 Codex，不代表服务端原生解码所有视频格式。
- 左右内容区独立显示骨架屏，中央画布显示少女加载动画；操作其它区域不受全局遮罩阻止。

画布标题、摘要和位置保存在 Codex 数据目录的 `node-workflow` 子目录，不改写原始聊天内容。创建、分叉和归档会操作真实 Codex 会话；模型调用沿用你的 Codex 配置和费用。

## 配置和开发

可选变量：`CODEX_CLI_PATH` 指定 CLI，`CODEX_HOME` 指定数据目录，`NODE_WORKFLOW_WORKSPACE` 指定 Desktop 初始工作区。默认通过 Codex 的 project/list 接口完整读取项目及所有根目录，再合并活动工作区和保存目录；只有旧版不支持接口时才使用旧 JSON 项目列表。

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run notices
npm run package
```

浏览器构建按需加载 Mermaid；Desktop 构建保留单包兼容方式，并缓存内嵌资源拼装结果。当前依赖实验性 App Server 接口和 Desktop 状态格式，版本变动可能需要适配。
本次本机使用的 CLI 为 `0.173.0-alpha.4.1`，不保证所有宿主版本行为一致。

外部新建、归档和更新优先由事件触发同步；页面可见时有约 15 秒兜底校验。Desktop 首屏资源仍约 4.7 MB，本版没有宣称把内嵌包也拆小。浏览器模拟验证和真实 Desktop 实测分开记录。

详见 [架构](docs/architecture.md)、[测试](docs/testing.md)、[安全说明](SECURITY.md) 和 [变更记录](CHANGELOG.md)。项目采用 MIT；依赖保留各自许可证。少女素材为本项目 AI 生成图，动画为 CSS 呼吸起伏。
