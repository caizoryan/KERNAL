# Edit -> evaluate -> render pipeline: static performance audit

Scope: code reading only, plus two throwaway Node micro-benchmarks (`bench.mjs`, `bench2.mjs` in this folder) that import `core/` and the real components and run the real `createEvaluator` on real documents. They have no DOM, no GL and no Solid, so they measure the evaluator, clone and operations only. The repo was not modified. Anything I did not verify in code is marked "speculative".

Test documents are small: `documents/*/document.json` is at most 214 KB pretty-printed, and the largest real graph is 172 nodes / 248 edges (`wilson-lockup-landscape`). Per-edit costs below are therefore small constants today. What matters is how they scale and how many times they are paid per input event.

## 1. What happens on one edit

### 1a. Gesture tick: slider drag, handle drag or node move, one pointer event

```
pointermove / input event                        (app/board.js:1446, app/controls.js:129)
 -> Display / Board calls preview(ops)           (board.js:452 moveNodes+preview; fieldEdits 1257; editFor 278)
 -> channel.preview(): preview = ops; show()     (app/channel.js:145-148)
 -> show(): reduce [...pending, preview] over `confirmed`
      each step = applyTransaction -> structuredClone(WHOLE doc)   (channel.js:39-48, core/operations.js:11)
      (+ structuredClone(value) per op, operations.js:25/30/32)
 -> setDocument(newObject)                       -> FLUSH 1: every document() reader reruns
      layout memo (all edges: port() x2, tieLayout, getComputedStyle x3)   (board.js:255-260, 1202)
      every NodeView style/classList/connected()/references() effect        (board.js:826-866, 1355-1379)
      every EdgeView d/classList effect, Inspector memos, Outline memo     (inspector.js:27,47; outline.js:21)
 -> createEffect in main.js:65 -> evaluator.update(doc) -> queueMicrotask(tick)
 -> tick() (core/evaluate.js:73-88)
      sweep resources; changedNodes(evaluated, latest): JSON.stringify(old.data) vs new for EVERY node
          (identity is lost by the clone, so the `old === node` shortcut at :128 never hits)  (:121-147)
      downstream(): evaluationEdges() computed 2x here + 1x in run(), scans all edges per popped id (:149-157)
      run(): topologicalOrder (Kahn, O(N*E)), re-evaluate dirty nodes only; others reuse previous result   (:161-176)
      onResults(results): ALWAYS a fresh object, even when nothing was dirty   (:87, :163)
 -> setResults(newObject)                        -> FLUSH 2: everything reading results() reruns again
      (layout memo again: board.js:242 reads results(); every NodeView; Inspector entries/lists memos)
 -> Frame displays: marks memo changes only for dirty nodes -> clock.next(draw) -> one rAF -> NEW <canvas> per redraw
      (components/frame/frame-display.js:22-30, 66-72)
```

Per gesture tick: 1 full document clone (2 if there is a pending transaction), 2 full reactive flushes, 1 evaluator tick. Nothing goes over the network during a gesture. Gestures stay local until release (`preview` is unsent, `channel.js:37`; the `range`, `scrub` and `pad` controls call `edit(v, true)` live and `edit(v)` once at the end, `controls.js:100-185`).

Measured evaluator side, node, no DOM or GL:

| Document | clone | tick on an identical cloned doc (what a node-move tick or echo costs) | tick with one data change | full `evaluate()` |
|---|---|---|---|---|
| woodgreen-test (121n/158e) | 0.21 ms | 0.70 ms | 2.0 ms | 17 ms |
| wilson-lockup-landscape (172n/248e) | 0.35 ms | 1.0 ms | 2.6 ms | 90 ms |
| synthetic x3 / x6 copies (516n / 1032n) | not measured | 3.6 ms / 11.3 ms | not measured | not measured |

The no-change tick grows by about 12.7x for 6x the nodes, so it is roughly O(N^1.4) or worse.

### 1b. Commit on release: transact()

```
channel.transact(): preview=null; pending.push(tx); show()    (channel.js:152-159)
   -> clone #1 (pending applied), setDocument, FLUSH 1+2 again
 -> send {type:"transaction"} over ws (operations only, not the document)
server  socket.on("message")                                     (server/main.js:161,191)
 -> documents.apply -> commit()                                  (server/document-service.js:33-48)
      per-document serial promise chain
      applyWithInverse: structuredClone(WHOLE doc) + clone per op value
      entry = {position,...tx, inverse}; JSON.stringify(entry); appendFile(log.jsonl) (async)
      loaded.log.push(JSON.parse(line))   <- re-parse "exactly what a restart reads back"
      track(): undo stack grows
 -> broadcast(): JSON.stringify(entry) once PER viewer socket      (server/main.js:144-148)
      sent to the sender too; includes `inverse`, i.e. old values, so the payload is ~2x the ops
client receives echo                                             (channel.js:99-106)
 -> confirmed = applyTransaction(confirmed, entry)   clone #2
 -> pending filtered; show() returns `confirmed` itself (no pending) -> setDocument(B)
      B is deep-equal to the optimistic doc A but has all-new object identities -> FLUSH 1+2 a third time
 -> evaluator tick: no changed nodes, but still stringify-compares everything and emits a new results object
Every 10 s: snapshot loop JSON.stringify(doc, null, "\t") + writeFile + rename   (document-service.js:60-79)
```

On release, each commit costs 2 clones, 2 evaluator ticks and 4 reactive flushes on the client, plus 1 clone and 2 JSON passes on the server. Nothing in the sequence is done twice on the network, but the client does apply every own transaction twice (optimistic, then echo).

### 1c. Time-driven (Clock) tick, while playing

`clock.frame` sets `time` (`app/clock.js:41-45`), then `createEffect(() => evaluator.setTime(clock.time()))` (`app/main.js:66`). `setTime` returns early if no node declares `time` (`evaluate.js:104-111`), which is good. Otherwise every frame it filters all nodes (`timedNodes`, :117), runs the same `tick()` as above on the same document object, dirties timed nodes and everything downstream, and calls `setResults(new object)`. That triggers flush 2 (including the layout memo) at 60 Hz.

Measured tick with time nodes, `wilson-lockup-landscape`: 66 ms. That is mostly the transforms themselves, which is inherent to the document. The synthetic x3 and x6 copies took 206 ms and 431 ms. The transforms are linear in the number of copies, so it is only an upper bound on bookkeeping overhead.

## 2. Findings, ranked by expected impact on edit latency

| # | Title | Where | Cost and scaling | Fix | Effort | Confidence |
|---|---|---|---|---|---|---|
| 1 | Document is replaced wholesale on every preview, commit and echo, with no structural sharing. This defeats fine-grained reactivity and the evaluator's identity shortcut. | `core/operations.js:11` (structuredClone), `channel.js:39-48`, `main.js:65`, consumers `board.js:826-1010`, `evaluate.js:128` | Every `document()` reader (all NodeViews, EdgeViews, layout, Inspector, Outline, `focusSet`) reruns on every pointer event, and again on echo. Cost is O(N+E) closures, plus the `connected()` and `references()` scans of every edge per input (O(inputs x E), `board.js:842-847`), per event. Grows with node count x gesture rate. | Make `applyOperation` copy-on-write along the path (clone only the touched spine). Untouched nodes and edges keep identity, so `changedNodes`' `old === node` shortcut works and per-node memos can use identity equality. The server gets atomicity for free (the original is never mutated). | M | high (mechanism), med (magnitude: constants are small for today's docs) |
| 2 | Evaluator emits a new `results` object on every tick, even if no node recomputed, and the edge layout depends on `results()`. | `evaluate.js:87,161-176` (new `{...}` per run), `board.js:242` (`port()` reads `results()[id]`) and `255-260` | Position-only edits, the echo, and every Clock frame trigger flush 2: the layout memo rebuilds all routes and all `d` strings, every NodeView and the Inspector rerun. Roughly doubles per-event reactive work. With time nodes it is 60 Hz full re-layout. | In `tick`, call `onResults` only if at least one node was recomputed; if `dirty` is empty, keep the previous object. Separately, make `portsOf` depend on a memo of each node's output key set rather than on `results()`. | S | high |
| 3 | View state is read through a fresh object on every call, so pan, zoom and selection changes rerun layout and every node. | `board.js:82` (`current()` builds `{...BLANK_VIEW, ...view()}`), `84-86`, `155-157`, `231-249`, `255-260`, `1355-1379` | `port()` -> `isPinned` -> `pinned()` -> `current()` makes the layout memo depend on the whole view signal. Each wheel or pan event (`board.js:422-440`) recomputes all edge geometry and reruns every node's style, classList, selected and hidden effects. `selectedNodes()` is an O(S) filter that every node and every edge's `related()` calls (O(N+E) x S). Pan latency scales with board size. | Define memos with equality for the fields that matter (`pan`, `zoom`, `pinned`, `selection` as a Set, `mode`, `level`) and read those. Take pan and zoom out of everything except the one transform effect (`board.js:903`). | S-M | high (mechanism), speculative (ms cost, no DOM bench) |
| 4 | Frame canvas redraw allocates a new `<canvas>` every time; the same Frame is drawn twice when spotlit; off-screen and hidden Frames are drawn anyway. | `components/frame/frame-display.js:22-30` (`createElement("canvas")`, `replaceChildren`), `board.js:890-899,952` (Spotlight backdrop plus the node's own Display), `board.js:1363` (`focus-hidden` is only a CSS class) | Each redraw of a dirty Frame allocates and fills a w x h x dpr^2 backing store (14 MB for 1800x1000 at 2x), then GC. Doubled when the Frame is spotlit. In tune mode every Outline row mounts a second Display (`board.js:210-224`). View level, Focus and off-screen position do not reduce evaluation or drawing. | Keep one canvas per Frame and resize or clear it. Skip drawing for Displays not intersecting the viewport (IntersectionObserver or board-rect check) and for `focus-hidden` nodes. Do not mount the node's own copy while it is the Spotlight. | S (canvas reuse), M (culling) | high |
| 5 | Evaluation is synchronous main-thread work in a microtask, with no cutoff and no demand: a change dirties all downstream nodes, and nodes feeding nothing visible still run. | `evaluate.js:73-88, 149-157, 161-176, 206-214`, `main.js:65` | Every dirty transform, including GL and canvas effects, runs back to back before the next pointer event. Even if the output is unchanged, all downstream nodes recompute (`downstream()` has no early cutoff). Full `evaluate()` measured 17-90 ms without GL, so one upstream slider that fans out to many effects is the likely stutter source. | Early cutoff: after a node recomputes, compare its outputs to `previous[id].outputs` (shallow, per key) and only dirty its dependents if different. Later: demand-driven evaluation from Frames, and previews of visible nodes only. | M (cutoff), L (demand) | high (mechanism), med (user impact, depends on the document) |
| 6 | Release hitch: own transactions are applied twice (optimistic, then echo), and the echo replaces the displayed document with an equal one under new identities. | `channel.js:99-106, 152-159` | One extra clone plus 2 flushes plus one evaluator tick at the moment the user lets go; coincides with the `preview(null)` re-render. This is the "snap" after a drag. | When the echo is for an own pending tx at the head of the queue and nothing else is pending or previewed, update `confirmed` and `position` but do not `setDocument`. Fall back to the current path on any mismatch. | S-M | med (correctness risk if the server ever transforms ops) |
| 7 | Evaluator bookkeeping is quadratic, and rebuilds the same derived graph several times per tick. | `evaluate.js:76-81` (`evaluationEdges` x2 plus in `run`), `149-157` (`downstream` scans all edges per popped id), `494-505` (Kahn: `edges.find`-style scan per node), `425-440` (`packets` scans all edges per node, called 2-3x per node), `274-294` (`functionDefinitions` re-runs `liveEdges` per visit), `296-326` (`callFunction` recomputes `functionDefinitions` and `evaluationEdges` per call), `129,135` (`JSON.stringify` per node and per edge) | Measured idle tick 0.9 ms at 172 nodes, 3.6 ms at 516, 11.3 ms at 1032. Function-call nodes (used in 21 nodes of `wilson-meh`) pay O(whole-graph derivation) per call per tick. Today this is below 3 ms, so it is not the main cost; it limits larger boards. | Build `{ byTo, byFrom }` edge indexes once per document identity (WeakMap cache) and use them in `downstream`, `kahn`, `packets` and `reachesItself`. Cache `functionDefinitions` per document. Drop the stringify compares once identity is preserved (#1). | M | high (measured scaling), low impact today |
| 8 | Outline: `scrollIntoView` runs on every edit; Outline memo rebuilds the model on every document change. | `app/outline.js:71-75` (effect reads `groups()` with no equality, `outline()` returns fresh arrays, `core/outline.js:54-69`) | In tune mode every pointer event of any drag queues a microtask that does `querySelector` and `scrollIntoView`, which forces layout and also fights the user's own scrolling of the Outline. | Make the effect depend on `selection().at(-1)` only (use `on(selection, ...)`) and give `groups` an equality function. | S | high |
| 9 | Inspector memos are eager and rerun on every `document()` and `results()` change. | `app/inspector.js:27,47` (`createMemo` is eager), `core/inspector.js:31,50` (`inputEdges` scans all edges per field), `:35` (deep `equal`) | Cost is O(selected nodes x fields x E) per flush, 2 flushes per event, even while the Inspector is closed, as long as something is selected. A 30-field node on a 250-edge graph is about 7,500 edge visits per flush. | Gate memos on `open()`. Precompute `edgesByTarget` once per document. | S | high (eager memo semantics), med (impact) |
| 10 | Layout memo reads CSS tokens via `getComputedStyle` on each recompute. | `board.js:259` (`tieTokens().pitch`), `1196-1204`; also `364, 378, 943` | Three `getComputedStyle` calls per layout. When a previous flush has dirtied styles (flush 2 follows flush 1's DOM writes), `getPropertyValue` forces a style recalc inside the memo. Speculative cost, certain call count. | Read the tokens once at startup and on theme or resize. | S | med |
| 11 | No `requestAnimationFrame` coalescing of preview events. | `board.js:1430-1449` (`drag` calls `move` per `pointermove`), `controls.js:129`, `channel.js:145-148` | Chrome frame-aligns `pointermove`, so usually 1 per frame; Safari, Firefox and high-rate mice can deliver several per frame and each one pays the full clone plus 2 flushes plus an evaluator tick. Speculative for Chrome. | Store the latest `preview` ops and flush once per frame via `clock.next` (the existing "frames redraw this way" mechanism, ADR 0005). | S | med |
| 12 | `ResizeObserver` callback copies the sizes map and sets it as a new object on every notification; the layout reads all sizes. | `board.js:147-151`, read in `position`/`port`/`ClusterView` | Any Display that changes size (a Frame resizing during a width drag, text) causes an additional layout flush within the frame; the sizes map is never pruned for deleted nodes. | Update only changed keys, and skip when the width and height are equal. | S | high (mechanism), low (impact) |
| 13 | Server `commit`: whole-document clone and a JSON round trip per transaction; unbounded in-memory log and undo stack; entry broadcast carries `inverse` and is re-stringified per viewer. | `document-service.js:33-48, 20-29`, `server/main.js:144-148` | A few hundred microseconds per human edit at today's sizes (clone 0.2-0.35 ms measured). Matters for agent loops (MCP `apply_transaction` per move). The log is 2.5 MB / 3641 lines for `woodgreen-3d` and is read, parsed and held in memory in full on first open (`readLog`, :181-189). | Path-copy (#1) removes the clone. Send the inverse only to the sender (or not at all); stringify once. Compact the log into a snapshot on open and cap the in-memory undo stack. | M | high |
| 14 | Headless Playwright pages are never closed; every agent screenshot or `get_outputs` leaves a full second client evaluating the Document on every later edit. | `server/headless.js:41-68` (`pages` is only cleared on browser disconnect) | After one agent screenshot of a document, a hidden Chromium tab subscribes to the channel and re-evaluates (including GL effects) on every edit for the life of the server. Doubles CPU and GPU load on the machine on edits to that document. Speculative on exactly how many pages accumulate in practice. | Close a headless page after N seconds idle; or only attach it for the duration of a request. | S | high (code), med (frequency) |
| 15 | One WebGL context per GL effect node via `resource()`; two on each shader-bearing Display (ribbon/accordion). | `evaluate.js:20-50`, `components/shader/shader-gl.js:15-16`, `shader.js:49`, etc. (about 10 components) | Browsers cap live WebGL contexts at about 16; past that the oldest are lost. A graph with many effect nodes can silently evict contexts. Not measured, so speculative. | Share one GL context across nodes, or a pool with LRU. | L | low |
| 16 | Component reload leaks modules. | `app/components.js:8` (`/modules/<version>/...`), `server/main.js:65-68` | Each reload imports a fresh module graph that is never released (the ES module map retains it). Dev-only, grows per reload. | Document it, or reload the page after N reloads. | S | high (mechanism) |
| 17 | `focusSet` and its dependents rebuild on every document change when Focus is on. | `board.js:201`, `core/focus.js:14-35` | O(visited x E) plus a new Set each event, which reruns every node's `hidden` effect. Only in view mode with Focus > 0. | Memoise on the edge structure, not the document identity. | S | med |

Verified non-problems (so nobody chases them):

- Evaluation is incremental and microtask-coalesced, and node position is excluded from dirtiness (`evaluate.js:121-147`), so moving a node never recomputes any transform.
- The DOM is patched, not rebuilt: nodes, edges, ties and clusters are keyed `For` items; each NodeView is built once with its Display under `untrack` (`board.js:1400-1410`).
- Gestures send one transaction at the end, and the view state is throttled to 200 ms (`channel.js:55-63`).
- Server writes are async: append-only log, atomic snapshot via tmp + rename, no sync fs.
- The vendored Solid is the production build (`vendor/solid/solid.js:146`, `IS_DEV=false`).
- The Clock does nothing while idle; Frames redraw via `clock.next` on a single rAF.
- Server-side listeners and sockets are cleaned up on close; the Board's window listeners are removed in `onCleanup`.

## 3. Structure: `app/board.js` (1449 lines)

Tangled responsibilities, with line ranges:

1. View-state accessors and derived state (`82-127, 153-210`), which are the source of finding #3.
2. Geometry: `port`, `position`, `layout`, `routeOf`, `tieAt`, `tieOnEdge` (`230-262, 363-381`). `portsOf` (`1210-1216`) also lives here and is duplicated logic of `functionPorts` in core.
3. Gesture engine: `drag`, pan, zoom, band select, tie gesture, move, resize, draw edge (`306-571, 1430-1449`).
4. Edit commands: add, duplicate, group, merge, swap, connect bars, command list (`573-702`).
5. Keyboard, clipboard, nudging (`704-822`).
6. Pure view components in the same file: `NodeView`, `EdgeView`, `TieView`, `ClusterView`, `SpotlightView`, `Palette`, `ViewLevel`, `ModeSwitch`, `PreviewButton` (`1012-1427`).

Small seams that would make perf work easier (none requires redesign):

- **`createBoardView(view, setView)`** returning memoised, equality-guarded accessors (`pan`, `zoom`, `pinned`, `selection` as a Set, `mode`, `flags`). All of `board.js` would read these instead of `current()`. Directly fixes #3 and is a prerequisite for any dirty tracking on the Board.
- **`createGeometry({nodes, edges, ties, positions, sizes, ports})`** in `app/geometry.js`, taking only what layout needs. `portsOf` moves to `core/`. Layout can then be cached per edge and invalidated by the nodes it touches, not by `document()` and `results()`.
- **`createGestures`** around `drag()`, so a single rAF coalescer (or `clock.next`) can wrap every `move` callback and `preview` in one place (#11).
- **A `render scheduler` in `channel.js`**: `preview()` and `show()` split into "mark dirty" and "flush once per frame", so clone and flush happen at most once per frame and the echo path can skip the flush (#6).
- **Split the view components out** (`NodeView`, `EdgeView`, ...) into `app/board/*.js`. This is mechanical, and it makes it possible to profile per component.

## 4. Quick wins vs structural changes

Quick wins (each S, low risk, independently shippable):

1. Return the previous `results` object when no node was recomputed (#2).
2. Reuse the Frame's `<canvas>` instead of creating one per redraw (#4, first half).
3. Fix the Outline `scrollIntoView` effect to depend on selection only (#8).
4. Gate Inspector memos on `open()` and index edges by target once (#9).
5. Cache `tieTokens()` (#10).
6. Close idle headless pages (#14).
7. Skip the echo flush when it equals the optimistic document (#6), or at minimum do it together with #1.
8. Coalesce `preview` through `clock.next` (#11).

Structural changes (M-L, worth planning together):

1. Copy-on-write operations (#1). It is the root cause of findings #1, #6, #7 (stringify compares) and #13 (server clone), and unlocks per-node reactive memos.
2. Per-field view memos and a geometry module (#3, seams above).
3. Early cutoff in the evaluator, then demand-driven or visible-only evaluation and drawing (#5, #4 second half). This is the only item that reduces the cost of heavy GL graphs; everything above reduces overhead around them.
4. Log compaction, undo cap, and sending `inverse` only to the author (#13).
5. If GL-heavy documents are common, a shared or pooled GL context (#15).

I would do, in order: quick wins 1-4, then the view-memo seam (#3), then copy-on-write (#1), then early cutoff (#5). Items 1-4 are small and safe, and #3 and #1 remove most of the per-event reactive work. Early cutoff changes evaluation semantics for components that return new objects with equal contents, so it needs a decision on what "equal" means.

## 5. Caveats

- No DOM or GPU numbers: all ms figures are Node-side evaluator, clone and operation timings. The reactive and DOM costs of #1-#3 are derived from reading code (counts of effects and loops), not measured.
- The runtime-profiling agent should confirm the order of #1-#3 and #4 on a real document; they are the places I would look first.
