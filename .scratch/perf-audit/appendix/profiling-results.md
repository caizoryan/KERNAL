# local-publisher: where editing time goes (profiling results)

Measurement only. Nothing in the repo was changed. All scripts, copies and outputs are under
`/private/tmp/claude-501/-Users-aaryan--claude-spares-spare-wUFFPw/24616d08-052b-4cf4-96e7-0059b7f51935/scratchpad/profiling/`
(called `<S>` below).

## Method

- Server: `PORT=4190 DOCUMENTS_DIR=<S>/docs-copy node --cpu-prof server/main.js`, against a copy of `documents/`. Stopped at the end.
- Client: Playwright 1.64.1 driving the installed Google Chrome (`channel: "chrome"`, new headless), 1600×1000, DPR 1. WebGL renderer reported: **ANGLE Metal, Apple M5** (real GPU, not SwiftShader).
- Driver `<S>/profile.mjs` (and `<S>/profile2.mjs`, the same plus Solid counters). Per document it:
  - presets the viewer's view state over the websocket (target node selected, Inspector open, zoom 0.6, panned onto the target), then loads `/d/<doc>`;
  - serves an **instrumented copy of `core/evaluate.js`** through `page.route` (repo file untouched): per evaluator tick it records run time, `onResults` time (the synchronous Solid update triggered by `setResults`), nodes evaluated, dirty-set size, and per-component transform time;
  - `profile2.mjs` also serves an instrumented `vendor/solid/solid.js` counting `runComputation` / `createComputation` / `cleanNode` calls;
  - init script: rAF timestamp loop (frame deltas), `longtask` PerformanceObserver, and a per-event cost probe (window capture listener → MessageChannel; "event → next task", i.e. handler + microtasks, and sometimes the following frame's rendering);
  - per interaction: CDP `Profiler` at 100 µs sampling (`.cpuprofile` saved), `Performance.getMetrics` deltas (Script/Layout/RecalcStyle durations), CDP `Network.webSocketFrameSent/Received` (count, bytes, client-observed transaction round trip).
  - interactions, all with real mouse/keyboard events, each step followed by one rAF: Inspector number-field scrub (40 × 4 px), node title drag (50 steps), Frame title drag (50), 10 title clicks, output→input edge draw (20 steps), ⌘Z, ⌘K "number" ⏎, Backspace, background pan drag (50), wheel pan (30), ⌃wheel zoom (30, via CDP with ctrl modifier), tune mode (T) + click a Frame + click Outline rows.
  - isolation: in the loaded page, a separate `evaluate()` / `createEvaluator()` on the live document: full evaluation, incremental single-param change, position-only change, `structuredClone` cost.
- Passes: `main` (profiler on, default targets), `clean` (profiler off), `worst` / `worst-clean` (target = node with the most expensive downstream), `solid` (counters). Results JSON: `<S>/out/results-{main,clean,worst-clean}.json`, `<S>/out-worst/results-worst.json`, `<S>/out-solid/results-solid.json`. Tables: `node <S>/table.mjs <results.json>`. Profile summaries: `node <S>/analyze.mjs <file.cpuprofile>`; caller attribution: `<S>/callers.mjs`.
- Server bench `<S>/bench-server.mjs` (imports `server/document-service.js` read-only, runs on `<S>/bench-docs` copies) + raw-ws round trips: `<S>/bench-server.json`.
- `core/evaluate.js` could not be run in plain Node: components import `solid-js/h` / `three` through the browser import map. Isolation timing was therefore done in the browser page instead (same code, separate evaluator).

### Documents

| document | nodes | edges | document.json | log.jsonl | DOM nodes on load |
|---|---|---|---|---|---|
| wg-chain (baseline) | 16 | 19 | 15 KB | 493 KB | 1,143 |
| woodgreen-3d-contd (three.js, ribbon/accordion) | 31 | 45 | 19 KB | 198 KB | 1,920 |
| wilson-prism-glass-blend (shader chain) | 39 | 96 | 27 KB | 106 KB | 3,287 |
| wg-intersect-layouts | 111 | 242 | 71 KB | 408 KB | 6,593 |
| wg-third-doorway (largest) | 339 | 677 | 214 KB | 1.2 MB | 19,372 |

### Caveats

- Fast machine (Apple M5). Absolute numbers will be larger on slower hardware; ratios between documents are the useful part.
- **Headless rAF deltas understate jank.** Frame-delta medians stayed at 16.7 ms nearly everywhere, even where the per-event cost was 27–33 ms per pointermove. Treat the per-event cost (and eval/onResults timings) as the main signal; frame columns are reported but weak.
- The harness paces one input per rAF (~30–60 events/s). A real mouse at 120 Hz with coalescing would feed the same per-preview cost at frame rate, so any per-step cost > ~16 ms means dropped frames.
- The "event → next task" probe has a floor: if a frame is due, the probe's task lands after rendering (~16 ms). Click and keydown numbers include that; compare pointermove numbers against the pan baseline of the same document.
- The 100 µs profiler inflates totals (`(program)` 15–50 %). The `clean` passes (profiler off) give the timing numbers below; the profiles give attribution.
- Some steps failed in some passes (the target title was covered by another node; no Frame was reachable in tune mode for 2 documents). These are marked ERR in the raw tables.

## Results per interaction (clean pass, profiler off)

Per-event = pointermove (or wheel) "event → next task", median/p95/max, ms. Eval = evaluator tick run time; onResults = synchronous UI update after a tick.

### Node and Frame drag (move preview; 0 nodes re-evaluated)

| document | per-move ms (med/p95/max) | eval ticks | eval run ms med | onResults ms med/max | Solid computations re-run / created per move |
|---|---|---|---|---|---|
| wg-chain | 3.8 / 5.3 / 5.7 | 52 | 0.1 | 1.0 / 1.6 | 858 / 132 |
| woodgreen-3d-contd | 6.0 / 7.2 / 12.6 | 52 | 0.1 | 1.7 / 3.8 | – |
| wilson-prism-glass-blend | 9.3 / 11.1 / 21.3 | 52 | 0.2 | 2.9 / 7.0 | 3,175 / 630 |
| wg-intersect-layouts | 10.9 / 12.1 / 13.5 | 52 | 0.5 | 2.7 / 3.3 | – |
| wg-third-doorway (node) | **26.3 / 30.3 / 41.9** | 52 | 1.6 | 7.3 / 11.4 | – |
| wg-third-doorway (Frame) | **29.7 / 32.9 / 36.8** | 52 | 1.5 | 8.9 / 12.9 | **13,592 / 2,048** |

Pan baseline for the same documents (view-state only, no document change): 2.4–5.6 ms per move for the small ones; **9.3 ms on wg-third-doorway**, with 3,824 Solid computations per pan step.

Each drag: **1 websocket transaction on release** (~300 B sent, ~470 B received); the previews are local only. The client-observed send→echo time was 12–16 ms. The server's own round trip for the same message is 0.2–0.8 ms (see Server), so the gap is time the browser main thread was busy.

### Inspector number scrub (live preview per move)

| document / target | per-move ms (med/p95/max) | nodes evaluated per tick | eval run ms med/max | onResults ms med/max | long tasks |
|---|---|---|---|---|---|
| wg-chain / union (3 downstream) | 3.7 / 4.8 / 23 | 4 | 0.2 / 0.6 | 0.9 / 1.4 | 0 |
| woodgreen-3d-contd / time (14 downstream) | 7.2 / 8.1 / 31 | 15 | 0.7 / 1.5 | 1.8 / 3.1 | 0 |
| woodgreen-3d-contd / wg-person (worst) | 8.5 / 10.3 / 15.4 | 12 | 1.0 / 3.1 | 2.0 / 3.5 | 0 |
| wilson / swirl (24 downstream) | 12.7 / 15.8 / 22.7 | 25 | 3.8 / 7.1 | 3.1 / 4.6 | 0 |
| wg-intersect-layouts / intersections | 17.2 / 18.5 / 24 | 3 | 5.0 / 7.0 | 3.0 / 3.9 | 0 |
| **wg-intersect-layouts / path l-family-a (worst)** | **27.4 / 29.9 / 71.4** | 5 | **17.0 / 30.2** | 2.7 / 4.3 | 1 (71 ms) |
| wg-third-doorway / image | 26.7 / 27.9 / 38.3 | 3 | 1.6 / 3.8 | 7.2 / 8.9 | 0 |
| **wg-third-doorway / path (worst)** | **30.6 / 33.7 / 72.6** | 4 | 6.5 / 12.6 | 7.2 / 9.9 | 1 (72 ms) |

Solid computations per scrub step: wg-chain 932 (133 created); wilson 3,207 (636 created); wg-third-doorway **13,405 (1,781 created, 15,377 disposed)**.
Websocket: one transaction on release (~230 B out, ~330 B in). Layout and style recalculation are small next to script: e.g. wg-third-doorway scrub took Script 0.87 s, Layout 0.095 s, RecalcStyle 0.034 s over the gesture.

### Other interactions (clean)

- **Select (title click):** 8–17 ms per click everywhere (near the probe floor). Sends one `view` message per selection change, batched at 200 ms (~230 B each). wg-third-doorway: 2,432 Solid runs per click.
- **Edge connect / undo / add (⌘K) / delete:** one transaction each (~300 B / ~350 B). The evaluator tick re-ran 1–14 nodes; onResults took 1.5–10 ms. Keydown cost on wg-third-doorway: delete 48 ms, ⌘K add p95 52 ms. On small documents it was 10–18 ms. ⌘Z on wg-third-doorway re-ran one intersections node (8.6 ms) plus a 9.2 ms onResults.
- **Wheel pan / ⌃wheel zoom:** 4–10 ms per wheel event (wg-third-doorway: 9–10 ms, p95 16, max 28). No document change. View state sent at most every 200 ms (6–7 messages, ~1.4–1.9 KB total per 30 events).
- **Tune mode + Outline rows:** 12–18 ms per row click; T keydown 21–36 ms on the two big documents.
- **Idle:** no work, no ws traffic, frames steady. Nothing animates while the Clock is paused.

### Load → first complete render

| document | ready (ms) | first render (ms) | first eval tick (ms) | long tasks (max) | dominant |
|---|---|---|---|---|---|
| wg-chain | 429 | 477 | 9 | 1 (311) | module load/compile `(program)` ~380 ms |
| woodgreen-3d-contd | 527 | 593 | 87–171 | 2 (313) | three.js `onFirstUse` 143 ms (shader compile), ribbon 154 ms on first eval |
| wilson-prism-glass-blend | 531 | 569 | 68–258 | 2 (312) | shader-gl `link` 173 ms + `createShaderRuntime` 52 ms |
| wg-intersect-layouts | 644 | 705 | 177–200 | 2 (305) | intersections 198 ms (16 nodes) |
| wg-third-doorway | 862 | 937 | 241–265 | 3 (440) | intersections 257 ms (37 nodes); board.js `connected` 73 ms + `references` 71 ms |

Every document had one ~310 ms long task at startup that does not depend on the document (wg-chain, 16 nodes, has it too). It is native `(program)` time while the app's module graph (all component modules) loads.

### Evaluation in isolation (in-page, separate evaluator)

| document | full evaluate | single-param change (nodes) | position-only change | no-change new object | structuredClone(doc) |
|---|---|---|---|---|---|
| wg-chain | 2.3–3.4 ms | 0.1 ms (4–9) | 0.0–0.1 ms | 0.1–0.2 ms | <0.1 ms |
| woodgreen-3d-contd | 22–26 ms (ribbon ~11–15, accordion ~10–17) | 0.3–0.5 ms (12–15) | 0.1 ms | 0.2–0.3 ms | 0.1 ms |
| wilson-prism-glass-blend | 67–81 ms (chromatic ~25, motion-blur ~20–32, grain ~15, blend ~8) | 0.4–3.3 ms median, **max 16–107 ms** (23–25) | 0.1–0.2 ms | 1.7–1.9 ms | 0.1 ms |
| wg-intersect-layouts | 132–144 ms (intersections ≈ 100 %) | 4.3–4.9 ms (3); **15.6 ms (5) for a path feeding intersections** | 0.3 ms | 0.5–0.7 ms | 0.2–0.3 ms |
| wg-third-doorway | 211–226 ms (intersections ≈ 99 %, ~5.7 ms per node) | 1.5 ms (3); 6 ms (4) for a path feeding intersections | 1.4 ms | 1.8–1.9 ms | 0.5–0.6 ms |

### Server

From `<S>/bench-server.json`, using the document service directly plus raw ws round trips to :4190:

| document | open (load + log replay) | apply 1 transaction (median/p95) | ws transaction round trip | snapshot write | bytes appended per edit |
|---|---|---|---|---|---|
| wg-chain | 2.9 ms | 0.10 / 0.17 ms | 0.17 ms | 0.2 ms | ~200 B |
| woodgreen-3d (3,648 log entries, 2.5 MB log) | 9.3 ms | 0.31 / 0.46 ms | 0.39 ms | 0.5 ms | ~220 B |
| wilson-prism-glass-blend | 0.8 ms | 0.13 / 0.16 ms | 0.21 ms | 0.3 ms | ~200 B |
| wg-third-doorway (148 KB doc) | 4.7 ms | 0.66 / 1.08 ms | 0.77 ms | 0.4 ms | ~210 B |

- Per edit the server appends **one line** to `log.jsonl` (`appendFile`, server/document-service.js:37). It does **not** rewrite whole files per edit.
- `document.json` is rewritten whole (pretty-printed, via tmp + rename) by a 10 s timer, only when the log advanced (document-service.js:66–80), and on ⌘S.
- Per edit the server does a `structuredClone` of the whole document (core/operations.js:11). That is 0.6 ms at 339 nodes.
- Over the whole session (about 40 page loads, about 1,000 edits) the server CPU profile shows 2.5 s busy. Most of it is static file serving and GC (`<S>/server-prof/CPU.20261109.175643.62870.0.001.cpuprofile`).
- The server is not a bottleneck.

## Hot functions (CPU profiles, profiler on)

**wg-third-doorway node drag** (`<S>/out/wg-third-doorway--node-drag-50.cpuprofile`, 1,473 ms busy):

- Total time:
  - `show` app/channel.js:39 → `setDocument`: 39.8 % (586 ms)
  - evaluator `tick` core/evaluate.js:73 (mostly its `onResults` → Solid): 31.7 %
  - Solid `runUserEffects`: 45.8 %
- Self time by file:
  - `(program)` 25 %
  - vendor/solid/web.js 15.5 %
  - vendor/solid/solid.js 13.9 %
  - app/board.js 10.7 %
  - core/evaluate.js 7.6 %
  - core/handles.js 3.9 %
  - core/operations.js 2.1 %
- Top self time:
  - `get` vendor/solid/web.js:317 (spread/`assign` prop getters): 6.4 %
  - `readSignal` solid.js:610: 3.4 %
  - `pathPoints` core/handles.js:157: 3.1 %, called from the path Display effect, components/path/path-display.js:23–30, for every path node on every preview
  - `cleanNode` solid.js:920: 2.6 %
  - `kahn` core/evaluate.js:495: 2.3 %
  - `current` app/board.js:82: 2.2 %
  - `getPropertyValue` (native): 2.2 %, all from `tokenNumber` app/board.js:1196 (`getComputedStyle` per `layout` memo recompute)
  - `applyWithInverse` core/operations.js:10: 2.1 %
  - `withDefaults` core/evaluate.js:417: 2.0 %
  - `changedNodes` core/evaluate.js:121: 1.5 %
  - `port`/`portsOf` app/board.js:241/1210: 2.6 %
  - `tieLayout` core/ties.js:61: 1.3 %
  - DOM `replaceChild`, `setAttribute`, `setProperty`: about 5 %

**wg-third-doorway Inspector scrub** (`<S>/out-worst/wg-third-doorway--inspector-scrub-40.cpuprofile`): same shape. polygon-clipping is 12.2 % (intersections re-run). The rest is the same Solid/board fan-out: solid.js + web.js 24 %, board.js 10 %.

**wg-intersect-layouts scrub of a path feeding intersections** (`<S>/out-worst/wg-intersect-layouts--inspector-scrub-40.cpuprofile`):

- `intersections.transform` components/intersections/intersections.js:24: 51.5 % total
- vendor/polygon-clipping/polygon-clipping.js: 50.6 % self (`compare` alone 17.8 %), via `polygonClipping.union` / `.intersection` at intersections.js:30/39
- Solid update: 23 %

**wg-third-doorway pan** (`<S>/out-worst/wg-third-doorway--pan-drag-50.cpuprofile`):

- `update` app/board.js:83 → `setView`: 44.7 % of busy time
- Self: solid web.js + solid.js 28.6 %, board.js 12.6 % (`current` app/board.js:82 5.2 %, the `layout` memo app/board.js:255 2.2 %)

**Load** (`<S>/out/wg-third-doorway--load.cpuprofile`):

- polygon-clipping 23.8 %
- `connected` app/board.js:842: 7.5 %
- `references` app/board.js:844: 7.3 %. Each scans every edge for every input port of every node.

wilson load: shader-gl.js `link` :121 24.5 %. woodgreen-3d-contd load: three.module.js `onFirstUse` :6799 17.9 %.

## Ranked bottlenecks

### Measured

1. **Every live preview (drag, scrub, Handle edit) costs time proportional to the whole Board, not to the change.** On wg-third-doorway (339 nodes):
   - 26–31 ms of main-thread work per pointermove even when **0 nodes are re-evaluated** (node/Frame drag);
   - about **13,400–13,600 Solid computation runs and about 1,800–2,050 computation creations** per move;
   - for comparison, wg-chain: 3.8 ms and 858 runs.
   - Cost grows roughly with node count: 3.8 → 6 → 9 → 11 → 26 ms across the five documents.
   - Split per move: about 7–9 ms in `onResults` (the `setResults` Solid update), 1.5 ms evaluator bookkeeping, and the rest in `show()` (app/channel.js:39) → `setDocument`.
   - This is above a 16.7 ms frame budget, so it drops frames on the biggest document.
2. **Expensive transforms re-run synchronously inside the preview.** `intersections` (polygon-clipping):
   - about 4–6 ms per node;
   - a path feeding intersections costs 15.6 ms per evaluator tick in isolation, and 17 ms median / 30 ms max per scrub step in-app on wg-intersect-layouts;
   - per-move cost reached 27 ms (p95 30, max 71 ms long task).

   Shader nodes in wilson:
   - single-param change median 0.4–3.8 ms, but maxima of 16–107 ms;
   - first evaluation pays GL link/compile: shader-gl.js:121, 173 ms on load.
3. **Fixed ~310 ms startup long task** (module load/compile, all documents). Then full evaluation is one synchronous long task: 177–265 ms on the intersections documents, 170 ms of three.js/ribbon first use, and about 230 ms of shader link on wilson.
4. **View-state changes (pan, zoom, select) also fan out across the Board:**
   - 3,400–3,800 Solid runs per pan/wheel step;
   - 9–10 ms per pan move on wg-third-doorway (2–5 ms on small documents);
   - noticeable but under budget on this machine.
5. Not a bottleneck: the server, websocket traffic and disk.
   - Per edit: 1 transaction message of ~230–310 B, ~330–490 B echoed, 0.2–0.8 ms on the server, a ~200 B log append, no whole-file rewrite.
   - Previews never touch the network.
   - Layout and style recalc are under 10 % of script time in every interaction.

### Inferred causes (from code + profiles, not separately measured)

- **A new Document object on every preview.**
  - `show()` (app/channel.js:39–47) runs `applyTransaction` → `structuredClone` of the whole document (core/operations.js:11) per pointermove.
  - So every `node()` accessor (`document().nodes[id]`, app/board.js:829) and everything that reads `document()` re-runs: the `layout` memo (app/board.js:255), `connected`/`references`/`outgoing`/`ports` per node (app/board.js:842–861), the Inspector, and every Display's `data()`.
  - `changedNodes` (core/evaluate.js:121) cannot use identity and falls back to `JSON.stringify` per node.
- **`setResults` replaces the whole results object every tick** (app/main.js:46, core/evaluate.js:87), even when 0 nodes changed. Every `result()` reader in every node and Display re-runs. This is the 7–9 ms onResults on wg-third-doorway.
- **Computations re-created per preview** (about 6 per node):
  - likely `() => Icon(component(), 32)` (app/board.js:1384), which rebuilds each node's icon element whenever `node()` changes; matches the `replaceChild` / `normalizeIncomingArray` samples;
  - plus other insert expressions that return fresh elements.
- **Forced style reads in the layout memo.** `tieTokens()` calls `getComputedStyle(documentElement)` three times (app/board.js:1196–1204) on every `layout` recompute, i.e. every preview.
- **Quadratic helpers** run on each recompute:
  - `kahn`/`downstream`/`reachesItself` (core/evaluate.js:149, 494, 507) scan all edges per node;
  - `connected`/`references` scan all edges per input port;
  - `functionPorts` scans nodes per call.

  They show at 1–7 % each. They dominate the load profile of the 339-node document.
- **"Sometimes laggy"** fits: lag appears when the edited node feeds `intersections`/shader/three.js nodes (bottleneck 2), or on large Boards for any drag (bottleneck 1). Editing a leaf in a small document stays at 4–8 ms per move.

## Could not measure / gaps

- On-canvas Handle drags inside a Frame (`editor.editFor/editMany`) were not driven generically. They use the same `preview()` path as the Inspector scrub, so the same costs are expected (inferred).
- Headless rAF deltas did not reflect main-thread load (see Caveats). Real-display frame drops were not measured.
- Outline rows could not be reached on woodgreen-3d-contd and wilson (no Frame clickable in tune mode at the preset view). Node drag on two worst-case targets hit "title covered", so the Frame drag stands in.
- Plain-Node evaluation was not possible (bare `solid-js` / `three` imports in components). It was measured in-page instead.
- Clock playback (time-driven re-evaluation) was not profiled. The Clock was paused in all runs.

## Raw artefacts

- CPU profiles:
  - `<S>/out/*.cpuprofile` (main pass, 68 files)
  - `<S>/out-worst/*.cpuprofile` (worst-case targets, 65 files)
  - Named `<doc>--<interaction>.cpuprofile`, e.g. `<S>/out/wg-third-doorway--node-drag-50.cpuprofile`, `<S>/out-worst/wg-intersect-layouts--inspector-scrub-40.cpuprofile`, `<S>/out/wg-third-doorway--load.cpuprofile`.
- Server profile: `<S>/server-prof/CPU.20261109.175643.62870.0.001.cpuprofile`
- Results JSON:
  - `<S>/out/results-main.json`
  - `<S>/out/results-clean.json`
  - `<S>/out/results-worst-clean.json`
  - `<S>/out-worst/results-worst.json`
  - `<S>/out-solid/results-solid.json`
  - `<S>/bench-server.json`
- Logs: `<S>/{main,clean,worst,solid}.log`
- Screenshots: `<S>/out/*--loaded.png`
