# Performance evidence for 0.1.36

These are controlled fixture results, not a promise about real Desktop end-to-end timings.

Scenario: 12 completed sessions, 300 archived rows, three canvas requests six seconds apart.
The fixture waits 8 ms per list request and 20 ms per thread/turn read. Windows timer scheduling adds overhead.

| Metric | 0.1.35 | 0.1.36 |
| --- | --- | --- |
| Canvas requests | 173 / 169 / 173 ms | 171 / <1 / <1 ms |
| Thread reads | 36 | 12 |
| Turn-list reads | 36 | 12 |
| Archived-list pages | 9 | 3 |
| Active-list pages | 0 | 1 (external-change reconciliation) |

The browser main JS entry shrank from about 4.03 MB to 619 KB by deferring Mermaid.
Additional diagram chunks load only when a Mermaid block is viewed. The image and CSS still have startup cost.

Desktop deliberately keeps the roughly 4.7 MB self-contained resource, but caches its assembly in the MCP process.
This release does not claim an equivalent reduction in Desktop transfer or parsing cost.

Regression tests check that external metadata edits and archives are discovered after the bounded index expiry,
and that completion notifications invalidate affected reads. Remaining profiling candidates include very large
root lists, spatial placement of large graphs, and a host-validated split-resource Desktop loader.
