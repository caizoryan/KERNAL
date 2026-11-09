# Performance and selection audit

Date: 2026-11-09 · Branch: `woodgreen` (uncommitted working tree) · Status: needs-triage

## Summary

**Why editing gets laggy.** Every live preview (each mouse move of a node drag, Frame drag or Inspector scrub) costs time proportional to the size of the whole Board, not to the edit. On the largest document (`wg-third-doorway`, 339 nodes) one mouse move costs 26–31 ms of main-thread work while re-evaluating zero nodes. That is nearly twice the 16.7 ms frame budget. The 16-node baseline costs 3.8 ms for the same gesture.

The probable cause is that each preview replaces the whole document with a fresh deep copy, so every UI computation that reads the document re-runs (about 13,500 Solid computations per move on the big document). A second source is a handful of slow node types (`intersections`, GL effects, `accordion`, `ribbon`, `union`) that redo avoidable work on every evaluation.

**Why Outline selection is buggy.** The Outline's rows stop updating after some changes, because the list that renders them is created inside a tracked effect and gets disposed when the group list changes. This was reproduced, and a fix was confirmed in a scratch copy. Four smaller selection defects were also reproduced.

**Not a problem.** The server, websocket and disk are not involved in the lag: one edit is one ~300-byte message and 0.2–0.8 ms of server time.

## How this was measured

Four subagents did the work; none changed the repo.

| Part | Method | Detail |
|---|---|---|
| Runtime profiling | Headless Chrome with a real GPU on an Apple M5, driven by Playwright against a copy of `documents/`; CPU profiles, per-event cost, Solid computation counts, websocket frames, server timings | [profiling-results.md](appendix/profiling-results.md) |
| Edit pipeline | Code reading of `core/`, `app/`, `server/`, plus two Node micro-benchmarks | [pipeline-audit.md](appendix/pipeline-audit.md) |
| Components | Code reading of `components/`, plus running saved documents' transforms in Node (no GL or canvas) | [components-audit.md](appendix/components-audit.md) |
| Selection | Code reading plus scripted Playwright repros | [selection-findings.md](appendix/selection-findings.md) |

Each finding below is tagged:

- **Measured**: a number from the profiling run.
- **Reproduced**: a bug triggered by a script.
- **Checked**: I read the cited code myself and it does what the finding says.
- **Reported**: from a subagent's code reading; I did not re-check it.

Caveats: the M5 is fast, so slower machines will see larger numbers. Headless frame timings understate jank, so per-event cost is the main signal. Handle drags inside a Frame and Clock playback were not profiled.

## Where the time goes

Per mouse move, median / p95 / max in ms (Measured):

| Document | Nodes | Node drag | Worst Inspector scrub | Pan |
|---|---|---|---|---|
| `wg-chain` | 16 | 3.8 / 5.3 / 5.7 | 3.7 / 4.8 / 23 | 2.4–5.6 |
| `woodgreen-3d-contd` | 31 | 6.0 / 7.2 / 12.6 | 8.5 / 10.3 / 15.4 | 2.4–5.6 |
| `wilson-prism-glass-blend` | 39 | 9.3 / 11.1 / 21.3 | 12.7 / 15.8 / 22.7 | 2.4–5.6 |
| `wg-intersect-layouts` | 111 | 10.9 / 12.1 / 13.5 | 27.4 / 29.9 / 71.4 | 2.4–5.6 |
| `wg-third-doorway` | 339 | 26.3 / 30.3 / 41.9 | 30.6 / 33.7 / 72.6 | 9.3 |

Other measurements:

- **Solid computations per drag move:** 858 on `wg-chain`, 3,175 on `wilson-prism-glass-blend`, 13,592 on `wg-third-doorway` (plus about 2,000 created and 15,000 disposed).
- **Evaluation during a node drag:** 0 nodes re-evaluated; the evaluator tick itself is 0.1–1.6 ms. The cost is the UI update around it.
- **Full evaluation:** 2–3 ms (`wg-chain`), 22–26 ms (`woodgreen-3d-contd`), 67–81 ms (`wilson-prism-glass-blend`), 132–144 ms (`wg-intersect-layouts`), 211–226 ms (`wg-third-doorway`). `intersections` is about 99% of the last two.
- **Load:** every document has a fixed ~310 ms block while the module graph loads, then the first evaluation as one block (up to 265 ms).
- **Layout and style recalculation:** under 10% of the time in every interaction.

## Performance findings, ranked

### 1. Whole-Board UI update on every preview

Effort M · Measured cost, cause inferred and Checked in code

- `core/operations.js:11` deep-copies the document with `structuredClone` for every transaction, including each preview. Every node and edge gets a new identity, so everything that reads `document()` re-runs and the evaluator's `old === node` shortcut never applies.
- The edge `layout` memo (`app/board.js:255`) reads `document()`, `results()` and the view through `port()`, so it recomputes every edge route on each of those changes.
- Per-node `connected` and `references` (`app/board.js:842`–`844`) scan edges per node; they cost 73 ms and 71 ms on load of the big document (Measured).
- `tieTokens` calls `getComputedStyle` on each run (`app/board.js:1196`, Reported).

Fix direction: keep identities stable for untouched nodes and edges (apply operations with structural sharing, or hold the document in a Solid store and reconcile), so only readers of the changed node re-run.

### 2. Results and view state change identity when nothing changed

Effort S to S–M · Reported, partly Checked

- The evaluator hands `onResults` a fresh results object on every tick, even with nothing dirty (`core/evaluate.js:87`, `161`–`176`). A position-only move, the server echo and every Clock frame therefore trigger a second full edge re-layout.
- View state is read through `current()`, which builds a new object each call (`app/board.js:82`, Checked). Every pan, zoom or selection change recomputes all edge layout and re-runs every node effect. This is why a pan step on the big document costs 9–10 ms and 3,400–3,800 computations (Measured).
- `selectedNodes()` returns a new array on every call (`app/board.js:84`, Checked), so its consumers re-run on any view change.

Fix direction: skip `setResults` when nothing was dirty; split view into separate memos for pan, zoom and selection with equality checks.

### 3. `intersections` recomputes everything, uncached

Effort M · Measured

- About 4–6 ms per node per evaluation (`components/intersections/intersections.js:24`–`45`), pairwise clipping with no caching.
- Scrubbing a path that feeds several of them: 17 ms median, 30 ms max per step, with a 71 ms long task.
- It is nearly all of the 130–260 ms first evaluation on the intersect documents.

Fix direction: cache flattened rings per input mark and results per input pair; consider moving the clipping to a worker.

### 4. GL effects have no pixel budget

Effort S to clamp, M for a lower resolution during interaction · Checked

- `components/shader/shader-gl.js:63`–`68` sizes the canvas as width × height × resolution with no cap. `rough-edge` at 1100×830 and resolution 6 is 32.9 megapixels; others run 17–19 (Reported).
- Each evaluation also rasterises the input marks into a second canvas of that size and uploads it. In a chain, each effect re-rasterises its inputs, so upstream marks are drawn several times (Reported).
- On `wilson-prism-glass-blend`, single-parameter changes had a 0.4–3.8 ms median but spiked to 16–107 ms (Measured).

### 5. Texture caches that never hit: `accordion` and `ribbon`

Effort S · `accordion` Checked, `ribbon` Reported

- `components/accordion/accordion-scene.js:73` compares the marks array by identity, but `components/accordion/accordion.js:84` builds a new array with `layoutSheet` on every evaluation. So every evaluation repaints the texture and disposes the GPU copy.
- In `woodgreen-3d-contd` the accordion sits downstream of `keyframes`, so this happens on every Clock frame.
- `ribbon` has the same pattern (`components/ribbon/ribbon.js:108`, `ribbon-scene.js:84`–`94`), and re-renders a 4×-pixel antialiased scene on each orbit drag.

Fix direction: compare element-wise, or keep the array identity stable when the inputs are unchanged.

### 6. `union` runs twice per drag update

Effort S–M · Checked

- The handle's `bounds()` calls `outline()` again (`components/union.js:61`, `74`), repeating the union the transform just computed.
- It re-unions when only `x`/`y` change (Reported).

### 7. Frame canvas recreated on every redraw

Effort S for reuse, M for culling · Checked

- `components/frame/frame-display.js:23` creates a new canvas and swaps it into the DOM each draw.
- It is drawn twice when spotlit (`app/board.js:890`–`899`), and off-screen or hidden nodes still evaluate and draw (Reported).

### 8. No early cut-off in the evaluator

Effort M · Reported

- When a node re-evaluates to the same output, everything downstream still re-runs. A `time` tick dirties its whole downstream chain every frame.
- Evaluator bookkeeping grows faster than linearly: an idle tick was 0.9 ms at 172 nodes and 11.3 ms at 1,032 in a Node benchmark. Not a bottleneck on today's documents.

### 9. Release hitch

Effort S–M · Reported

- A transaction is applied twice on the client: optimistically, then again when the server echoes it (`app/channel.js:99`–`106`, `152`–`159`). The echo swaps in an equal document under new identities, costing four reactive flushes and two evaluator ticks.
- Largely disappears once finding 1 is fixed.

### 10. WebGL context count and no context-loss handling

Effort S for loss handling, L for a shared context · Reported

- `wilson-prism-glass-blend` has 14 GL nodes and `woodgreen-3d` about 15; ribbon and accordion Displays add one more each. Browsers cap contexts at about 16.
- There is no `webglcontextlost` handler anywhere, so a dropped context leaves a blank canvas.

### 11. Smaller items

All effort S · Reported

- `lens-blur`: 128 taps at full resolution.
- `tiny-stroke`: `structuredClone` on every evaluation.
- `repeat` and `kaleidoscope`: no cap on count.
- `duotone-dither`: a new canvas per evaluation for named colours.
- Inspector memos are eager and scan edges per field (`app/inspector.js:27`, `47`).
- `server/headless.js:41`–`68`: headless pages are never closed, so one agent screenshot leaves a hidden second client re-evaluating on every later edit.
- The server's log and undo stack grow without bound in memory (`server/document-service.js:33`–`48`).
- Seven effects (`grain`, `dither`, `duotone-dither`, `lens-blur`, `grain-brush`, `mask`, `shader`) hand-copy `effectTransform` instead of using it, so a fix to the helper misses them.

## Selection findings

| # | Finding | Status | Where | Severity |
|---|---|---|---|---|
| 1 | Outline rows freeze or go stale | Reproduced, fix confirmed in a scratch copy | `app/outline.js:95`–`96` | High |
| 2 | Outline scrolls back to the selected row on any view change | Reproduced | `app/outline.js:71`–`75` | Medium |
| 3 | Clicking an already-selected node in a multi-selection doesn't narrow to it | Reproduced | `app/board.js:525`–`533` | Medium |
| 4 | Shift-click on empty Board clears the selection; shift band-select replaces instead of extending | Reproduced | `app/board.js:316` | Low |
| 5 | A remotely deleted node's selection returns on undo | Reproduced | `app/board.js:84`–`86` | Low |
| 6 | Backspace, group and ungroup act on selected nodes not visible in tune mode | Suspected (the delete was observed) | `app/board.js:603`, `771`–`773`, `788` | Low–medium |
| 7 | Cmd-click on an Outline row acts as a plain click; Outline picks drop selected edges and ties | Suspected | `app/outline.js:36`, `app/board.js:268` | Low |

**Finding 1 in detail.** The `For` that renders groups is created inside the `Show` child function (Checked). When the group or row count changes, that function re-runs, disposes the `For`, and leaves dead DOM behind.

- Repro A: in `wg-intersect-marks`, spotlight Frame `m-family`, then `m-nest`. The title updates but the rows stay the old Frame's, and later Frame changes don't update them.
- Repro B: switch "group by" to steps and back. Labels go blank, counts read 0, icons show "?".
- Fix: hoist both `For`s out of the `Show` child. This fixed both repros in the scratch copy.

**Structural causes.**

- The `Show` with a function child that builds a `For` is a trap wherever it is used; worth a grep.
- Stale ids are filtered when selection is read but never pruned from the stored selection.
- Each pointer handler has its own shift and toggle rules; there is no single "apply a pick to the selection" function.

## Recommended order

1. **Outline rows bug** (selection 1). Small, confirmed fix, and the main user-visible selection problem.
2. **Identity churn** (performance 1 and 2). The largest lag source. Start with the small parts: skip `setResults` when nothing is dirty, and give selection, pan and zoom their own memos. Then stable document identities.
3. **Cheap component fixes** (performance 5, 6, 7 and selection 2): texture cache keys in `accordion` and `ribbon`, reuse the union in `bounds()`, reuse the Frame canvas, scroll the Outline only when the selection changes.
4. **`intersections` caching** (performance 3).
5. **GL pixel budget and context-loss handler** (performance 4 and 10).
6. **Selection semantics** (selection 3–7), ideally by first introducing one shared pick function.
7. **Evaluator early cut-off** (performance 8), then the smaller items.

Re-run the profiling harness after step 2 to see what remains before investing in steps 4–7. The harness scripts and raw CPU profiles are in the session scratch directory listed at the end of [profiling-results.md](appendix/profiling-results.md); that directory is temporary.

## Gaps

- Handle drags inside a Frame were not driven. They use the same preview path, so the same costs are expected.
- Clock playback was not profiled, so the per-frame cost of `time`-driven chains (performance 5 and 8) is from code reading only.
- Two worst-case node drags and Outline clicks on two documents failed in the harness.
- Canvas and GL costs in the components audit are from code reading; only the profiling run measured them, and only on the documents listed above.
