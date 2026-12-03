# Validation

## Automated tests

`npm test` compiles test-target TypeScript in memory and runs Node's built-in test runner.
It uses fake App Server methods and temporary data, never the developer's real chats.

Coverage includes cache coalescing, expiration, rejected reads, selective lifecycle invalidation,
external metadata/archive reconciliation, list revision responses, final-answer hydration,
provider-specific model catalogs, graph branching, and workspace discovery.
The storage fallback test also covers hosts that deny browser storage.

## Browser checks

Install Python and Playwright separately if running the optional UI script:

```sh
python -m pip install playwright
python -m playwright install chromium
npm run test:ui
```

On Windows you can instead set `PLAYWRIGHT_CHANNEL=msedge` to use an installed Edge browser.

The scripts intercept `/api/*` with synthetic data. It checks independent skeletons,
canvas-only loading bounds, sidebar controls during loading, content crossfade, and stable geometry.
It does not archive, create, or read any real Codex chat.
The Desktop smoke test reads the packaged HTML produced by `npm run check:package`,
hosts it in an opaque sandbox iframe, and exercises the mocked MCP bridge and Mermaid renderer.
Run `npm run package` and `npm run check:package` before `npm run test:ui`.

## Release gate

1. Run typecheck, unit tests, both production builds, and packaging.
2. Start the packaged MCP runtime and read the Desktop resource; verify version, inline assets, mascot, and no unresolved relative chunk imports.
3. For a real Desktop acceptance pass, restart the host, open the plugin, switch projects/roots, create a test branch, and check external archive synchronization.

Mocked UI evidence and successful installation are not substitutes for step 3. Do not claim real-host timing improvements from fixture timings alone.
