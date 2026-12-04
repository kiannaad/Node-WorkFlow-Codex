# Changelog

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
