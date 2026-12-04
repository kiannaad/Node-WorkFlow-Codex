# Node Workflow for Codex

A local conversation canvas for exploring Codex chats as real turn and branch trees.
Built for **Windows + Node.js 24+ + Codex CLI**. This is an unofficial community plugin, not an OpenAI product.

[中文说明](README.md) · [Architecture](docs/architecture.md) · [Changes](CHANGELOG.md) · [Security](SECURITY.md)

![Conversation canvas with synthetic demo data](docs/images/workbench.png)

## What it does

- Lists workspace root chats and shows their real branches on a draggable canvas.
- Opens the selected turn's final Markdown answer, including tables and Mermaid diagrams with zoom/pan.
- Reuses an existing chat for tail replies and forks historical turns; supports explicit branching and local file/image/video attachments.
- Shows a temporary canvas node before dispatching creation, reconciles the real turn afterward, and provides check-only recovery for uncertain responses.
- Loads composer/answer components on demand in browser mode; discovers skills/plugins only after slash/at input.
- Switches existing Codex workspaces and models; opens a selected node's native Desktop chat.
- Provides root renaming and archive menus, resizable sidebars, tree layout, and viewport persistence.
- Uses independent sidebar skeletons and a canvas-only loading mascot, with error/retry states.

Conversation data stays in your existing Codex environment. Canvas edits do not rewrite chat history.
Model requests still go through Codex and may incur your usual usage charges.

## Install from this repository

The committed `release/codex-node-workflow` directory contains the built plugin; no npm install is needed for normal use.

```powershell
codex plugin marketplace add https://github.com/kiannaad/Node-WorkFlow-Codex.git
codex plugin add codex-node-workflow@node-workflow
```

Restart Codex after installation. If your Desktop supports MCP Apps global entrypoints,
open **Node Workflow** from its plugin/app entry. This does not require sending a chat message.
Host UI placement depends on the Desktop version; the plugin does not patch the Desktop executable.

For browser mode, ask Codex to open the current workspace's node canvas,
or call `open_node_workflow` with an absolute `workspacePath`.

If your CLI does not accept a Git URL marketplace, clone the repository and add its absolute local path:

```powershell
git clone https://github.com/kiannaad/Node-WorkFlow-Codex.git
codex plugin marketplace add "C:\path\to\Node-WorkFlow-Codex"
codex plugin add codex-node-workflow@node-workflow
```

## Runtime configuration

| Variable | Purpose |
| --- | --- |
| `CODEX_CLI_PATH` | Optional absolute path to `codex.cmd` or `codex.exe`; otherwise discovered on PATH. |
| `CODEX_HOME` | Codex data directory; defaults to `~/.codex`. |

Desktop project discovery uses the native project/list API, preserves its order and filters missing directories. It restores the last valid selection, otherwise selecting the first valid project. Legacy JSON projects are used only when the native method is unavailable.
The App Server methods and Desktop state format are experimental and can change between Codex versions.
The local CLI used during development was `0.173.0-alpha.4.1`; host compatibility is not guaranteed for every release.
If no workspace is found, create/open a valid local Codex project first.

## Develop and validate

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run notices
npm run package
```

`npm run dev:web` starts the Vite frontend only; it does not provide the authenticated backend.
Use a built plugin for real sessions or the mocked UI tests described in [testing](docs/testing.md).

`dist/web` uses lazy Mermaid chunks for browser mode. `dist/desktop` remains self-contained
for MCP iframe compatibility. Packaging copies only the built runtime, manifests, skill, and notices.

## Limitations

- Windows is the supported runtime. Linux/macOS are not supported by the current CLI-launch and file-opening code.
- External Desktop changes are event-driven where available, with a 15-second visible-page reconciliation fallback.
- The Desktop inline resource remains roughly 4.7 MB; this release reduces repeated reads, not all startup transfer cost.
- Cached completed answers may be reused briefly; generation events invalidate affected entries.
- The mascot uses an AI-generated PNG with CSS breathing motion, not independently animated sprite layers.
- Archiving is a real Codex action. Root archive includes the descendant chats known to the workspace index.

See [security and data handling](SECURITY.md) before using sensitive chats.

## License and assets

MIT for project-authored code and contributed project assets; third-party components retain their own licenses
in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The prayer mascot was generated with imagegen for this project;
it is not copied from a third-party character pack. AI-generated assets may not receive identical copyright treatment in every jurisdiction.
