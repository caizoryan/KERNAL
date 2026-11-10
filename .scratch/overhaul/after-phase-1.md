# Overhaul: Phase 1 measurements and remaining work

Branch: `woodgreen`; measured uncommitted working tree based on `4df47fd`. Phase 1 was subsequently committed as `02ccdbd`; the measurements below retain their original provenance.

## Verdict

Ticket 06's implementation and automated reader-isolation checks are complete. Manual behaviour acceptance remains open: [manual-testing.md](manual-testing.md). All **579 Node tests pass**.

Phase 1's performance exit test is **not met**: the 339-node Document still costs **10.3 ms / 2,482 Solid runs per drag move**, versus **5.5 ms / 191 runs** for the 16-node Document. This is a large improvement, but not document-size-independent dragging and not the intended under-1,000-computation target.

## Method and comparability

- Apple M5, Chrome headless, real GPU: `ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)`, 1600×1000.
- `npm run profile -- wg-chain wg-third-doorway wilson-prism-glass-blend`; profiler and node-view counters **off** for headline timings. Documents copied to temporary directories; originals untouched.
- Same 50 drag steps, 40 scrub steps, 50 pan steps and event-to-next-task metric as [baseline.md](baseline.md). Solid counts include the whole measured interaction, divided by its step count (not just the node itself).
- The saved baseline's absolute timings did not reproduce today. Re-ran `4df47fd` in a detached worktree, with the **same current harness**, same Documents and GPU; removed the worktree afterwards. Computation counts reproduce exactly, but old-code drag is now 47.3 ms rather than the saved 26.3 ms. The cause of timing drift was not established; do not conflate the two baselines or call small timing differences improvements/regressions.
- A separate node-binding counter pass and a separate CPU sampling pass establish attribution, not headline timings. No concurrent profiling runs.

Raw retained evidence: [profiling/before-4df47fd.json](profiling/before-4df47fd.json), [profiling/after.json](profiling/after.json), [profiling/node-view-counters.json](profiling/node-view-counters.json), [profiling/cpu-run.json](profiling/cpu-run.json), [drag profile](profiling/drag.cpuprofile), [profile summary](profiling/drag-analysis.json).

## Fresh before/after (same harness)

All times ms, median / p95 / max.

### Original commit `4df47fd`

| Document | Nodes | Node drag | Inspector scrub | Pan | Solid runs/move: drag | scrub | pan |
|---|---|---|---|---|---|---|---|
| wg-chain | 16 | 5.5 / 7.6 / 11.1 | 6.1 / 7.4 / 11.7 | 5.9 / 6.5 / 7.4 | 784 | 793 | 214 |
| wg-third-doorway | 339 | 47.3 / 55 / 59.8 | 49 / 69.4 / 74.3 | 14.1 / 16.7 / 26.2 | 13,211 | 13,333 | 3,824 |
| wilson-prism-glass-blend | 39 | 15.6 / 17.8 / 18.8 | 22.8 / 26.7 / 51.4 | 3.8 / 4.6 / 9.4 | 3,205 | 3,237 | 545 |

### Phase 1 working tree

| Document | Nodes | Node drag | Inspector scrub | Pan | Solid runs/move: drag | scrub | pan |
|---|---|---|---|---|---|---|---|
| wg-chain | 16 | 5.5 / 6.3 / 6.4 | 6.3 / 8.2 / 25.7 | 5.9 / 6.6 / 7.1 | 191 | 392 | 211 |
| wg-third-doorway | 339 | 10.3 / 11.7 / 12.3 | 24.4 / 27.5 / 32.9 | 13.3 / 18.2 / 27.1 | 2,482 | 5,031 | 3,789 |
| wilson-prism-glass-blend | 39 | 6.2 / 7.7 / 8.5 | 17.6 / 19.5 / 26.5 | 3.7 / 4.4 / 9 | 1,037 | 2,194 | 543 |

Big-document drag: **78% lower median against the refreshed baseline**, **61% lower against the original saved baseline**, **81% fewer computations against either**. Pan is effectively unchanged; Phase 2 is still needed. Small-document scrub is effectively unchanged in this fresh comparison. Scrub remains evaluation-heavy, particularly on the GL-heavy Wilson Document.

## Reader isolation (ticket 06)

Separate dev-counter pass: a 50-step title drag produces exactly these node DOM-binding updates:

| Document | Target | Class runs | Style runs | Other nodes |
|---|---|---|---|---|
| wg-chain | eb7e0aa3 | 50 | 50 | 0 |
| wg-third-doorway | td-p-window-i0 | 50 | 50 | 0 |
| wilson-prism-glass-blend | swirl | 50 | 50 | 0 |

This proves class/style binding isolation, not that every intermediate memo is O(1). Node result, component, data and port memos stop equal values propagating; function-call ports still observe declarations. Focus depends on membership/Edges, not positions. The remaining broad consumers are the Edge layer and Inspector/model derivations.

`test/document-readers.test.js` additionally drives 50 structurally shared position changes: only the changed node's subscriber runs; node/Edge/Tie/Cluster id lists retain identity. It covers a disposed first caller, deletion/reinsertion and cleanup with the owning Board.

## Release and server echo

Single samples from each clean drag, **event/message to next task**, not CPU duration or statistical distributions. RTT is transport/ack latency, separate from echo processing.

| Document | Release before → after | Echo before → after | RTT before → after |
|---|---|---|---|
| wg-chain | 17.5 → 17.5 | 3.1 → 0.6 | 15.56 → 15.22 |
| wg-third-doorway | 46.4 → 18.4 | 37 → 0.4 | 24.05 → 11.23 |
| wilson-prism-glass-blend | 14.8 → 20.8 | 10.3 → 0.2 | 8.67 → 16.99 |

The big-document server-echo hitch is no longer a second full reactive rebuild. Local release still costs about one frame and is **not eliminated**, and the Wilson release sample is worse. More repetitions would be needed for reliable release distributions. Each drag sends exactly one Transaction. Position-only drags publish zero evaluation results after Phase 1, versus 52 result publications in the refreshed old-code run.

## Remaining CPU cost and Phase 2 order

Separate sampled drag on `wg-third-doorway`, Board counters off: 673.2 ms non-idle sampled time over the whole interaction; 263.1 ms is unattributed `(program)` time. Inclusive shares overlap and must not be added together.

- Solid propagation dominates: `markDownstream` **78.8 ms self / 11.7%** of non-idle time; `runUpdates` **373.5 ms inclusive / 55.5%**.
- **Edge layout memo** (`app/board.js:259`): **86.6 ms inclusive / 12.9% of non-idle sampled time**, roughly **1.7 ms per drag step**. Includes port resolution (**51.0 ms inclusive**); `tieLayout` itself is **13.2 ms self**. Edge DOM assignment is additional, so layout's 12.9% is not the whole Edge-layer cost.
- Inspector's `inputEdges`: **28.9 ms self**, **29.7 ms inclusive / 4.4%**, despite no data change during a title drag. A shared Edge index still has concrete value.
- `current()` spreads view state repeatedly; pan still has about 3,800 computations/move and whole-layer routing.

**Next:** 08 (view state in parts) and 10 (shared Edge index), then bring **11 (incremental layout)** forward immediately after those, rather than waiting for selection cleanup. Layout is material but not the sole bottleneck; extracting layout without changing its dependencies will not finish the job. Keep 09/12/13 afterwards for unified selection and tested Board decisions. No reason to jump to Component/GL work to solve title-drag cost.

## Caveats / manual handoff

- Browser runs loaded all three Documents and exercised title drag, Inspector scrub, selection, connect, undo, add/delete, pan and zoom without page/console errors.
- The Wilson tune-mode harness check could not find its Frame on screen (`no frame visible in tune mode, frames=1`), in both before and after runs. This is an automation coverage gap, **not** a tune-mode pass or evidence of a new regression. Tune/Outline checks for the two Woodgreen Documents ran.
- Screenshots were inspected for a basic Board/Inspector render, not full acceptance. Two-viewer convergence, every Display/Handle gesture, Focus, pins, Spotlight, Ties and Clusters still need the [manual checklist](manual-testing.md).
- No commits, merge or changes to `old/` were made.
