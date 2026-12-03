# Security and local data

This unofficial plugin runs on Windows and starts your locally installed Codex App Server.
It does not supply models or API credentials. It uses your existing Codex configuration.

- The browser server binds to loopback and authenticates API requests with an ephemeral token.
- The Desktop view calls an app-only MCP tool. It does not expose the local HTTP token to model context.
- The plugin reads conversation data from Codex; canvas metadata lives under `CODEX_HOME/node-workflow` (default: `~/.codex/node-workflow`).
- Attachments are saved locally beneath the same data directory. They are not part of this repository.
- Creating a root or branch sends a real message. Archiving changes real Codex sessions, including all descendants when archiving a root tree.
- Local file links use the Windows default application; the older reveal route opens the containing folder.
- Markdown raw HTML is disabled. Mermaid uses strict security mode. External web links open via the host or browser.
- This plugin is not a multi-user server. Do not expose its loopback HTTP listener through a public proxy.

Do not include tokens, session JSONL, private messages, attachments, or your Codex configuration in issues.
For a sensitive report, use GitHub's private vulnerability reporting on this repository if available.
Otherwise contact the maintainer privately before disclosing exploit details.
