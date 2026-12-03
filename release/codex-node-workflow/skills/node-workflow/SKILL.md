---
name: node-workflow
description: Open a local node canvas for Codex conversations in the active workspace.
---

# Codex Node Workflow

When the user asks to view or organize Codex conversations as a node graph, call `open_node_workflow` with the active workspace's absolute path. Open the returned URL in the user's browser if it was not opened automatically. The canvas displays real turns and verified branches; it cannot delete turns or alter conversation history. New roots and branches create real Codex conversations. Keep the response concise after opening the workbench.
