# Shutdown lifecycle (0.1.40)

Closing the embedded page or receiving ui/resource-teardown rejects local pending bridge requests and removes their timers and abort listeners. New host calls are blocked until page restoration. AbortSignal is honored while waiting for shared initialization and tool replies. This does not claim cancellation of work already dispatched by Desktop to MCP.

The plugin handles MCP stdin EOF, transport close, SIGINT and SIGTERM through one idempotent shutdown path. It stops loopback HTTP/SSE connections, aborts internal fetches and allows already accepted mutations up to 500 ms to settle. App Server pending requests reject immediately. Closing its stdin first permits the CLI wrapper and descendants to exit normally. After 1 second, Windows fallback terminates only that owned PID tree; local waiting is bounded at 2 seconds. No process-name-wide termination is used.

Validation on Windows: 21 Node tests and four UI smoke suites passed. A real compiled MCP process with a live workbench exited 31 ms after EOF with no survivors among five tracked processes. An independent App Server probe exited in 37 ms (three tracked processes). A deliberately unresponsive owned fixture was reclaimed in 1246 ms with no tracked survivors. These are isolated samples, not Desktop end-to-end benchmarks or guaranteed timings.

Desktop's separate issue that can recreate a window against a retired local connection is not fixed by this plugin release. The installed Desktop binaries and integrity checks are unchanged.
