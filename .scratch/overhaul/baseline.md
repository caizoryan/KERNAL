# Overhaul baseline (before Phase 1)

Measured 2026-11-09 with `npm run profile` (`scripts/profiling/run.mjs`) on the unchanged code at git `4df47fd` (detached worktree of HEAD, so concurrent uncommitted edits in the checkout are not included). Documents copied from `documents/` to a temp dir. Apple M5, Chrome headless, ANGLE Metal (real GPU), 1600x1000, profiler off.

Per-mouse-move cost is "event to next task" for `pointermove`, ms, median / p95 / max (50 drag steps, 40 scrub steps, 50 pan steps). Solid runs/move is `runComputation` calls per step.

| document | nodes | node drag ms | Inspector scrub ms | pan ms | Solid runs/move: drag | scrub | pan |
|---|---|---|---|---|---|---|---|
| wg-chain | 16 | 3.9 / 6.5 / 9.1 | 3.5 / 5.7 / 8.4 | 1.6 / 2 / 2.2 | 784 | 793 | 214 |
| wg-third-doorway | 339 | 26.3 / 28.6 / 36.9 | 28.7 / 31.9 / 52.6 | 9.4 / 10.8 / 15.9 | 13,211 | 13,333 | 3,824 |
| wilson-prism-glass-blend | 39 | 9.4 / 10.2 / 11.9 | 13.3 / 15.4 / 22.5 | 2.5 / 3.3 / 3.6 | 3,205 | 3,237 | 545 |

Agrees with the audit (`wg-third-doorway` drag 26.3 ms, about 13,500 Solid computations). Phase 1 exit test: wg-third-doorway drag should cost about what wg-chain does (about 4 ms, under 1,000 computations).

Rerun after a change: `npm run profile -- wg-chain wg-third-doorway wilson-prism-glass-blend`. Run-to-run noise on this machine is roughly 1 ms on medians.
