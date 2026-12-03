# Architecture and cache boundaries

```mermaid
flowchart LR
  Browser[Browser canvas] --> HTTP[Authenticated loopback HTTP]
  Desktop[Desktop MCP App] --> Bridge[App-only MCP API]
  Bridge --> HTTP
  HTTP --> Index[Workspace and turn indexes]
  Index --> RPC[Local Codex App Server]
  Index --> Store[Local canvas metadata]
```

The browser and Desktop surfaces share React components. Desktop calls the MCP bridge instead of fetching
same-origin HTTP directly. The MCP server starts a loopback workbench and a child Codex App Server process.
All thread mutations go through Codex's APIs; canvas labels and geometry use a separate local JSON store.

## Read paths

- Active and archived workspace pages are aggregated and shared for 15 seconds.
- Row metadata (update time, status, title, preview, parent) invalidates affected snapshots when external Desktop changes are discovered.
- Completed snapshots live for up to 60 seconds, active snapshots 1.5 seconds, and lifecycle events invalidate them immediately.
- Final-answer requests hydrate deferred assistant outputs and return only the final assistant entry. Both server and view have short bounded caches.
- Model catalogs are cached per provider for 5 minutes; thread settings remain separate.
- Unchanged list revisions return a small response, avoiding repeated full-list transfer and regrouping.
- Canvas projections reuse unchanged snapshot identities, selection, overrides, and saved positions.
- Concurrent reads share promises. Failures are removed; old in-flight completions cannot repopulate an invalidated entry.
- The hidden Desktop page pauses revision requests. Visible revision polling uses a 2-second cadence; lists reconcile about every 15 seconds.

## UI loading

The left list and right answer each own a skeleton layer. Their chrome remains mounted while content crossfades.
The prayer mascot belongs to the central canvas only, so its bounds follow sidebar resizing/collapse.
Headers, search, collapse controls, and unrelated regions stay available during a read.

## Resource strategy

Browser builds split Mermaid with `React.lazy`. Desktop builds retain inline dynamic imports because a
relative chunk path is not a reliable origin inside the MCP iframe. The assembled HTML is cached per MCP process.
This is a compatibility tradeoff, not a claim that Desktop startup now has a small bundle.

The framework's origin/CSP requirements are documented by the [MCP Apps project](https://apps.extensions.modelcontextprotocol.io/api/documents/csp-and-cors.html).
No external CDN is required for charts or the mascot.
