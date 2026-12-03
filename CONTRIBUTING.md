# Contributing

Use Node.js 24+ and a current Codex CLI on Windows. Install dependencies with `npm ci`.

Before a change is ready, run:

```sh
npm run typecheck
npm test
npm run build
npm run package
```

Tests use fabricated sessions and must never read the contributor's real chat history.
Keep cache invalidation and Desktop/browser compatibility tests when changing data loading.
Document whether a result was verified by unit tests, a mocked browser, or a real Desktop host.

The browser build can split resources; the Desktop build deliberately remains self-contained.
Do not add arbitrary network dependencies to the Desktop view.

Make small changes with a clear explanation of the observed problem, the resulting behavior,
and the validation performed. Never commit personal configuration or conversation data.
