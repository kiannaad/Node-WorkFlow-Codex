# Changelog

## 0.1.52 — 2026-12-06

- 文件链接右键菜单改为独立遮罩关闭；选项在指针按下时直接执行，避免外部关闭监听抢先卸载菜单。
- 右侧增加打开结果或错误状态；测试覆盖 pointerdown 早于 click 的操作，并实测本地打开接口可启动 VS Code 和资源管理器。

## 0.1.51 — 2026-12-06

- 修正 Desktop 内嵌页右键菜单点击后未执行打开动作的问题，在指针按下时先触发菜单命令。
- VS Code 查找增加 Windows App Paths 注册表，支持安装在自定义目录中的版本。
- Desktop 内嵌页测试增加本地链接右键打开请求验证。

## 0.1.50 — 2026-12-06

- 本地代码链接左键优先使用 VS Code，避免错误的 Windows 文件关联将 `.ts` 文件交给视频应用。
- 本地文件链接右键可选择 VS Code、系统默认应用、资源管理器或复制路径；带行号链接继续定位到指定行。

## 0.1.49 — 2026-12-05

- 页面顶部增加可随时打开的使用说明，解释根会话、轮次节点、分支与四步上手流程。
- 指南明确真实 Codex 聊天与画布数据的边界，以及精确标题模式对 Desktop 阅读的影响；支持 Esc 和按钮关闭。

## 0.1.48 — 2026-12-05

- 工作区下拉仅列出真实工作区，移除可选的“切换工作区”占位项；旁边增加用途说明。
- 标题模式改为定宽下拉框，避免工具栏按钮宽度挤压文字；根会话菜单改称“定位尾部节点”。

## 0.1.47 — 2026-12-05

- 根会话右键菜单增加定位尾部与定位头部；尾部按最长路径、同深度优先最下方叶节点选取，已加载的树直接定位。
- 标题模式旁增加悬浮说明，提示精确模式会让 Desktop 原始会话显示 JSON。模式只作用于之后创建的节点，已有节点标题不随切换改变。

## 0.1.46 — 2026-12-05

- 工作区可切换提问标题与精确标题。精确模式要求后续回复输出带 title、answer 的 JSON；title 用于节点及右侧栏标题，原问题仍用于修改提问。
- 本地代码文件链接保留行列号，使用 VS Code 的 --goto 定位；普通文件链接继续使用系统默认应用。

## 0.1.45 — 2026-12-05

- 创建窗口的未发送文字和分支选项按工作区、目标节点及编辑模式分别保存；关闭或重载后恢复，提交成功后清除。
- 附件文件仍需重新选择；不把 File 对象写入浏览器持久存储。

## 0.1.44 — 2026-12-05

- 右侧回答栏标题与所选轮次节点标题一致，不再回退到根会话标题。
- 创建窗口支持 Ctrl+V 粘贴剪贴板图片和复制的 MP4 文件，沿用 8 个、32 MiB 的附件限制。

## 0.1.43 — 2026-12-04

- 节点提交后先显示本页预览，绘制可见后再读取附件和后台创建；成功替换为真实节点，异常保留提示并支持只读检查结果。
- 创建请求在服务进程内去重；串行同步选择，保护并发创建和工作区切换，避免旧列表剔除刚新增的选中会话。
- 浏览器按需加载输入框、回答和审批面板；输入引用符号后才获取技能/插件目录。Desktop 仍保留内联单包兼容方式。
- 仓库默认 README、GitHub 简介与插件展示简介改为中文；保留英文 README 入口并纠正旧工作区配置说明。


## 0.1.42 — 2026-12-04

- Reuse the same chat when replying from its latest terminal turn. Create a new chat only for historical anchors or an explicitly forced branch.
- Add an explicit branch checkbox and preserve forced branching for the edit-prompt flow. Keep the existing explicit forks API compatible.
- Validate all turn pages, reject unfinished anchors and duplicate in-process submissions, and recheck the tail after resume. Errors do not silently create fallback chats.
- No existing chats are deleted, archived, merged, or rewritten by this release.


## 0.1.41 — 2026-12-04

- Add a scrollable composer suggestion list: slash selects skills, at-sign selects enabled plugins or skills, with filtering, arrow navigation, Enter/Tab insertion and Escape/outside dismissal.
- Highlight recognized skill/plugin references while editing; send native skill/mention inputs for root and fork turns, retaining attachment input.
- Use workspace-scoped native skills/list and plugin/list with a short cache. Resolve references before creating chats; plain messages do not query catalogs.
- Desktop-only interface commands are not represented as executable model instructions. Highlighting confirms recognition, not execution.


## 0.1.40 — 2026-12-04

- Stop embedded host calls and release pending requests on pagehide or host resource teardown; honor cancellation during initialization and tool calls.
- Close loopback HTTP connections and abort internal fetches on MCP EOF, transport close, or termination.
- Shut down the owned App Server through stdin EOF, reject pending requests immediately, and bound fallback process-tree cleanup on Windows.
- Desktop's separate retired-context restart defect remains outside this plugin release.


## 0.1.39 — 2026-12-04

- List only existing Desktop project folders, preserving native project order. Historical active/saved folders no longer create dropdown entries.
- Restore the last successfully selected workspace; on first use or stale selection, choose the first valid Desktop project. Preferences persist outside the sandbox iframe.


## 0.1.38 — 2026-12-04

- Discover every native Codex project via the paginated `project/list` API, including all roots per project, instead of treating the legacy global-state JSON as the full project catalog.
- Keep active/saved folder workspaces, deduplicate normalized paths, and use native project names. Ignore stale legacy project entries when the native API is supported; use legacy projects only when the method is unavailable.
- Refresh workspace options on dropdown focus/open and window focus, coalescing simultaneous reads.
- Add migrated-state, multi-page/multi-root, empty-native-list and failure/fallback tests. No personal workspace is hardcoded or inserted into Codex state.

## 0.1.37 — 2026-12-04

Critical Desktop startup fix for the first public package.

- Restore the portable relative MCP working directory and entrypoint. Desktop did not expand `${PLUGIN_ROOT}` in `cwd`, causing Windows error 267 before the UI could start.
- Resolve built resources relative to the server module, so an unrelated process working directory cannot break resource reads.
- Accept resource addresses cached from 0.1.34–0.1.36 while serving the current self-contained HTML.
- Add a manifest regression test and make package validation launch using the actual manifest, then verify resource access from an alternate cwd and through a legacy URI.

The startup failure was in the packaged launch configuration. Earlier browser and direct-server tests bypassed that configuration and therefore missed it.

## 0.1.36 — 2026-12-04

First public source release, following local iterations 0.1.1–0.1.35.

- Independent sidebar skeletons with subtle pulse/crossfade, stable chrome, and no global input lock.
- Canvas-only prayer mascot that follows the available canvas bounds.
- Workspace active/archive indexes, metadata-driven snapshot invalidation, and bounded final-answer caches.
- Unchanged list revisions, lifecycle-triggered refreshes, longer fallback list polling, and hidden-page throttling.
- Provider-specific model catalog caching, concurrent canvas refresh coalescing, and projection reuse.
- Lazy Mermaid resources for browser mode, cached Desktop resource assembly, and SVG reuse.
- Clean browser/Desktop build directories, portable workspace discovery, corrected manifest prompt, and CODEX_HOME support.
- Model preference fallback for sandboxed Desktop frames that deny localStorage.
- MIT license, dependency notices, tests, packaging script, CI, and public installation documentation.

Compatibility: Windows runtime, Node.js 24+, experimental Codex App Server APIs. Desktop still uses the self-contained diagram bundle.

## Earlier local milestones

The pre-public iterations introduced real turn/branch projection, final-answer Markdown rendering,
model/workspace switching, root grouping and renaming, attachments, tree layout, Desktop embedding,
native chat navigation, archive synchronization, resizable sidebars, dark UI, context menus,
and the generated pixel-art loading mascot. Personal session histories and local investigation notes are not published.
