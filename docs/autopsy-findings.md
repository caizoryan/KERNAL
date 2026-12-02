# Codebase Autopsy, Simplification & Clean-Sheet Rewrite Findings

_Based on full inspection of `core/`, `room/`, `worker/`, `library/`, `agent/`, `migrations/`, `app/`, `components/`, `GLOSSARY.md`, `docs/principles.md`, and ADRs 0001–0036. No existing source files were modified._

---

## Executive Summary & Current Footprint

Local Publisher has a coherent domain model (`GLOSSARY.md`, `docs/principles.md`) and extensive tests, but its codebase (~36.4k LOC JS + ~4.5k LOC CSS across 250+ source files) carries heavy evolutionary scaffolding from three major pivots across ADRs 0001–0036 (Node + JSON log + headless Playwright + flat components → Cloudflare Worker + Durable Objects + Automerge + D1/R2 + VFS `owner/name` + marks-carried Handles + History/Branches), alongside substantial UI, component, and geometry duplication.

### Observed Footprint

| Area | Files | Lines / Size | Notes |
|---|---:|---:|---|
| `components/` | 156 `.js` | 13,986 LOC | 97 components (38 flat `.js` + 62 folders + 3 empty dirs), 30 `*-display.js` + `preview/helpers.js` (2,691 LOC), plus 5,137 LOC of `.svg` icons and project-specific `wg-*` inside Core |
| `app/` | 58 `.js`, 3 `.css`, 5 `.html` | 8,236 LOC JS, 5,207 LOC CSS, 174 LOC HTML | `app/style.css` (4,496 LOC), `app/board.js` (1,909 LOC), `app/inspector.js` (454 LOC), `app/channel.js` (406 LOC) |
| `core/` | 58 `.js` | 7,870 LOC | Mostly DOM-free, but includes component stdlib (~1.1k LOC), `core/ → app/` leaks, and `edits.js` (819) / `evaluate.js` (741) |
| `worker/` | 33 `.js` | 3,935–3,960 LOC | `document-object.js` (768), `account-sync.js` (563), `automerge-storage.js` (348), `index.js` (255) |
| `library/` | 5 `.js` | 964 LOC | VFS `library.js` (568), `version-store.js` (179), `library-sync.js` (115), `zip.js` (87), `memory-blobs.js` (15) |
| `room/` | 7 `.js` | 596–602 LOC | Pre-Worker / pre-Automerge room layer (`document-room.js` 396–402 LOC) |
| `agent/` | 3 `.js` | 507–563 LOC | `mcp-server.js`, `tools.js`, `viewer-results.js` |
| `migrations/` | 9 `.sql` | 60 LOC | D1 schema split across 9 incremental migrations |
| `documents/` & `.scratch/` | — | 44 MB + 15 MB | Dead ADR 0007 legacy `document.json`/`log.jsonl` folders (`documents/`) and historical specs (`.scratch/`) |

### Target Direction

Retain almost all current product functionality while cutting total JS code by **~45–50% (~18,000–21,000 LOC target)** and eliminating cross-cutting evolutionary layers:

- **`engine/`**: Minimal, pure, DOM-free graph, transaction, and evaluation engine.
- **`sdk/`**: Deep, version-stable runtime primitives for component authors (schema presets, handles, 2D geometry, SVG tree, shader effects, Three.js stage/runtime, stack layout, text layout, media).
- **`ui-sdk` + `app/`**: One composable UI layer across all 5 HTML pages, panels, modals, Board interactions, and renderers.
- **`server/`**: Day-1 Automerge + D1 + R2 + typed Workers RPC + direct MCP server with zero legacy Node/Snapshot+Log/bare-name/AST-parser adapters.
- **`components/`**: Thin, declarative modules that import only from `sdk/` and `ui-sdk`.

---

## 1. Conceptual & Product Simplifications

The largest code reductions come from collapsing overlapping concepts that cut across `edits`, `evaluate`, `inspector`, `board`, and `server`:

### A. Collapse 4 Edge Kinds → 2 (`Wire` + `Expression`)

Currently `edge.from` has **4 untagged shapes**: `{ node, output }`, `{ node, field }`, `{ variable }`, and `{ expression }`. Predicates are split (`isVariableSource` in `core/evaluate.js:565`, `isExpressionSource` in `core/expression.js:27`, and `from.field !== undefined` checks), forcing 3–4-way branching across `edits.js`, `evaluate.js`, `edge-index.js`, `edge-rule.js`, `inspector.js`, and `reference-search.js`. This also causes subtle bugs (`replaceNodes`, `swapConnections`, and `mergeNodes` in `core/edits.js` filter on `edge.from.node` and silently skip Expression edges, whereas `renameNode` rewrites them; `core/edge-index.js` inserts `undefined` into `outgoing` and `key(undefined, undefined)` into `outputs` for non-node sources).

- **Drop Variables (`create-variable`, `read-variable`):** Any primitive node (`number`, `string`, `colour`, etc.) referenced as `=@accent.value` serves as a named wireless value. Removing Variables deletes `create-variable`, `read-variable`, `variableWriters()`, `variableKind()`, `searchVariables()`, and variable handle-forwarding.
- **Unify `@`, `#`, and `=` into one `Expression` edge:** Every input holds one of three things:
  1. Its literal value in `node.data`
  2. A **Wire**: `{ node, output }` (drawn on the Board)
  3. An **Expression**: `{ expression }` (typed with `=`, where both `@node.output` and `#node.field` live inside `=`, including a bare `=@circle.marks` that passes non-primitive values straight through without arithmetic).
- **Eliminated surface:** `edge.reference`, `from: { variable }`, `from: { node, field }`, `pickReference`, 3 separate Inspector chip/search flows, and all 4-way edge-source switches. Autocomplete inside `=` collapses `searchSources` and `searchFields` in `core/reference-search.js` (already ~90% identical) into one search.

### B. Collapse the 5-Axis Board Visibility System

`app/board.js` (1,909 LOC) simultaneously coordinates **5 overlapping visibility/layout axes**:
1. **3 Modes** (`normal`, `view`, `tune`)
2. **8 View Levels** (`core/view-level.js:5-28`: grid, bare frames, frames only, previews only, no edges, no port names, dim edges, everything)
3. **4 Focus Levels** (`core/focus.js`: `all`, `linked`, `neighbours`, `selected`)
4. **Spotlight** backdrop (locked/unlocked, hidden in tune mode)
5. **Pinned nodes** (`core/pinned.js` — a separate `.pinned-layer` with its own screen-pixel drag path `movePinned`)

- **Simplification:** Collapse to **2 modes** (**Graph** vs **Focus/Tune**) + **optional Spotlight backdrop** + **1 Focus toggle** (isolate connected/upstream to selection). Dropping the 8-step `view-level` matrix and the screen-space `pinned` layer removes dual-coordinate drag paths, `core/view-level.js`, `core/pinned.js`, the `ViewLevel` HUD, and substantial conditional rendering/CSS in `board.js`.

### C. Collapse 3 Generations of Handles → 1 (Visual Marks-Carried Handles)

Three handle models coexist today:
1. **Pre-ADR-0028 `handle` ports:** `declaresHandlePort` in `core/evaluate.js:276,282,303` and `handleEdgesOf` in `core/edits.js:503-508`.
2. **ADR 0028/0034 marks-carried Handles:** Direct manipulation closures travelling along `marks` edges and crossing function calls.
3. **Value Handles (`editOutput`):** `core/handle-edits.js` (58 LOC), requiring `Symbol.for("local-publisher.value-handle")`, `editableInputs` tracking in `core/evaluate.js:678,691-692`, `routeHandleEdits`, and an inverted 3-state `handlesMuted` default (on for marks edges, off for data edges) in `core/edits.js:412-423`.

- **Simplification:** Remove legacy `handle` ports outright. Weigh dropping `editOutput` Value Handles so `handlesMuted` becomes a simple boolean (`false` by default on marks edges), `core/handle-edits.js` disappears, and value nodes (`number`, `slider`, `map`, etc.) stay pure transforms.

### D. High-Leverage Product Cuts & Boundaries to Weigh

- **Ties (`core/ties.js` 314 LOC + `core/route-groups.js` 25 LOC + `app/tie-tokens.js` + tie-pruning in 9 `edits.js` functions + cut/drag gestures in `board.js`):** ~600+ LOC across the stack purely for visual wire-bundling points that do not affect evaluation. Clean auto-routed curves + Containers + `=` Expressions eliminate most wire tangles without making `ties` a third selectable Document primitive (`nodes`, `edges`, `ties`).
- **Per-Account DB-Synced Radial Menu Customization (`core/radial-menu.js`, `core/radial-arrangement.js`, `worker/radial-menu.js`, `migrations/0008_radial_menu.sql`, `AccountSync` sync):** If the radial menu stays, deriving Rings statically from the unified Command list removes a D1 table, Worker routes, and sync logic.
- **Keep Core lean; move rich editors & project components out of Core:**
  - Move campaign/project components (`components/wg-chain.js`, `components/wg-person/`) out of `core/` into a user Library bundle.
  - Move component-oriented engines currently in `core/`—`path-edit.js` + `point-editor.js` + `polygon-edit.js` (1,123 LOC), `svg-marks.js` + `svg-tree.js` (513 LOC), `runs.js` + `text-handle.js` + `app/text-editor/` (~1,280 LOC + vendored ProseMirror), `fold-geometry.js` (262 LOC), `paragraph-metrics.js` (199 LOC)—into `sdk/` or component-level packages so they do not clutter the core graph engine.

---

## 2. Concrete Deep-Module Abstractions (Real LOC Reduction)

### A. Runtime Component SDK (`sdk/`) — **Saves ~2,300–2,700 LOC in `components/`**

Currently `components/` contains **13,986 LOC across 156 `.js` files** (plus 5,137 LOC of `.svg` icons). Because a component version only bundles its own folder (`library/library.js:15-26`), cross-component relative imports (`../shader/...`, `../accordion/...`, `../preview/...`) create a versioning snag. Exposing shared deep modules via a version-stable runtime `sdk/` (mapped in the browser import map) solves both duplication and isolation.

| Proposed `sdk/` Module | Current Duplication Observed | Net Est. Savings |
|---|---|---:|
| **`sdk/schema.js`** | **78 of 97 components** manually re-declare `export const inputs` mirroring `export const schema` (641 LOC), while the other 19 copy-paste `Object.fromEntries(...)` mappers. **44 of 97** declare identical `outputs = { marks: { kind: "marks" } }`. Repeated field groups: `strokeStyle` (28 components, ~130 LOC), `effectCanvas` (16, ~48 LOC), `boxTransform` (11, ~44 LOC), `focusOrigin` (6, ~18 LOC), `sceneCamera` (3–4, ~42 LOC), `typography` (5, ~30 LOC). Derive `inputs` from `schema` (`input: false` opt-out + extra non-schema inputs) and provide composable presets. | **~550–680 LOC** |
| **`sdk/shader.js`** | 5 effects (`dither.js:60-94`, `duotone-dither.js:62-102`, `grain.js:65-101`, `lens-blur.js:65-98`, `mask.js:35-52`) bypass `effectTransform` and copy-paste its body verbatim. `duotone-dither.js:106-133` reimplements a 28-line canvas CSS colour parser (named CSS colours belong once in `colour.js`). Across 14 fragment shaders: Vogel disc loop duplicated **7×**, cell hash/value noise **6×**, `originX`/`originY`/`focus` **6×**, luma/uniform headers **14×**. Unify under `defineShaderEffect({ schema, uniforms, glsl })` + shared GLSL chunks + sensible max-dimension pixel caps in WebGL (`shader-gl.js`). | **~400–490 LOC** |
| **`sdk/three.js`** | `ribbon-display.js` (192 LOC) copy-pastes ~160 lines verbatim from `accordion-display.js` (274 LOC); `wraptype-display.js` (89 LOC) duplicates the stage/resize/rAF/reset shell (`radial-accordion-display.js` already delegates to `accordion-display.js`). `accordion-scene.js`, `ribbon-scene.js`, and `wraptype-scene.js` duplicate offscreen `WebGLRenderer` creation/disposal, spherical camera math, 2-light rig, `CanvasTexture` marks painting/caching, and lit/flat materials. `accordion-geometry.js` and `radial-accordion-geometry.js` duplicate 40-step bisection. | **~385–445 LOC** |
| **`sdk/handles.js`** | `circle.js:49-67` and `arc.js:62-80` share a verbatim 19-line `circleHandle`. `boundsHandle`/`levelHandle` repeats across 6 components (`union`, `morph`, `snowflake`, `tiny-stroke`, `frame`, `image`), plus repeated `{ ...handle(...), matrix: IDENTITY, bounds: unionBounds(...) }`. Rotate-dot + swept-angle math repeats in `group`, `polygon`, `svg`; grip scaling in `path`, `polygon`, `svg`; double-click `mountPointEditor` toggle in `path`, `polygon`, `svg`; one-line `valueHandle` in `number`, `string`, `markdown`. Also cache `union.js` `outline()` so `handle.mount().bounds()` stops recomputing polygon union twice. | **~255–295 LOC** |
| **`sdk/stack-layout.js`** | `components/rows.js` (221 LOC) and `components/columns.js` (221 LOC) are literal 100% axis-swapped clones (`schema`, `inputs`, `transform`, `layout`, `dropIndex`, `moveIndex`, `around`, `handle`, reorder drag, strip gap drag, tabs). Replace with `defineStack({ axis: "x" \| "y" })`. | **~195–205 LOC** |
| **`sdk/geometry.js` + `sdk/svg.js` + `sdk/point-editor.js` + `sdk/media.js`** | **2D Geometry:** Affine matrix math (`IDENTITY`, `multiply`, `applyMatrix`, `invert`, `groupMatrix`) implemented 3–4× (`handles.js`, `svg-marks.js`, `mark-rings.js`, `fold-geometry.js`); Bézier eval 3× (`path-edit.js`, `mark-rings.js`, `ties.js`); `nearestOnSegment` 3×; SVG arc F.6.5 2× (`mark-rings.js` vs `path-edit.js`); `pathPoints` (`handles.js`) duplicates `absoluteSegments` (`path-edit.js`); arc-length polyline walkers 4× (`squiggle`, `trim`, `path-text`, `ribbon-geometry`); `ringsToD` 5× (`snowflake`, `path-text`, `union`, `intersections`, `trim`); Catmull-Rom 2× (`squiggle`, `draw-line`); float regex 5×; `distanceToSegment` 2×; Murmur3 hash 2× (`squiggle`, `dust`). **SVG:** Merge `svg-marks.js` (331), `svg-tree.js` (178), `xml-safe.js` (4) around one `walkSvgTree` engine. **Point Editor:** Replace 13+ `if (isPath)` branches and 3× `d` re-parsing per render in `point-editor.js` (491 LOC) + `polygon-edit.js` (49 LOC) with a small geometry adapter. **Media:** Share CORS image pixel loader (`extract-colours` + `vectorize`) and font loader/measurer (`shape-wrap`, `text-letters`, `wraptype`, `frame-display`, `frame-export`). Add `WeakMap` caching to `intersections.js`. | **~500–650 LOC** (across `core/` + `components/`) |

Also standardize `components/` on one folder layout (`<name>/<name>.js` + `<name>.svg`, removing `components/icons/` indirection and the 3 empty directories `maquette-binding`, `maquette-section-state`, `zz-fixture`).

---

### B. `ui-sdk` + Unified Renderers (`app/`) — **Saves ~2,500–3,000 LOC JS + Large CSS Reduction**

`app/` (~8,236 LOC JS, 5,207 LOC CSS) currently splits across **two rendering paradigms**: Solid `h(...)` (with ~26 manual `h(...)()` thunk-unwrapping calls) on `index.html`, and raw imperative DOM (4 custom `el()`/`element()` builders + ~55 inline `Object.assign(document.createElement(...), ...)` calls) across `documents.html`, `account.html`, `settings.html`, `sign-in.html`, `history-actions.js`, `share-dialog.js`, `trust-prompt.js`, and half of `colour-picker.js` (bridged back into Solid via `createEffect`).

Building every page, panel, modal, and component Display on one `ui-sdk` eliminates that split and collapses ~25 ad-hoc UI implementations into **6 deep primitives**:

1. **`useDrag` / `pointerDrag` gesture engine:**
   Replaces **18+ separate drag state machines**: `board.js:dragBoardPointer` (called 8× with manual threshold/zoom/preview-commit boilerplate), `controls.js` (`scrub`, `pad`), `colour-picker.js:draggable`, `edge-resize.js`, `history-slider.js`, `text-editor/session.js`, `core/handles.js:drag`, `core/point-editor.js:press`, and **11 component Displays** (`gradient`, `keyframes`, `number`, `tiny-stroke`, `draw-line`, `wg-person`, `wraptype`, `accordion`, `fold-lines`, `ghost-layout`, `rows`/`columns`). Centralizes pointer capture, threshold, `shift`/`alt` modifiers, live preview → single commit, and `onCleanup` auto-cancel.
2. **`Overlay` (`Dialog` + `Popover`) with one LIFO `Escape` stack:**
   Replaces 3 raw `<dialog>` modals (`share-dialog.js`, `trust-prompt.js`, `history-actions.js`), 2 backdrop bars (`command-bar.js`, `connect-bar.js`), 3 click-away popovers (`colour-picker.js`, `radial-menu`, `docs/reader.js`), and **7+ uncoordinated `Escape` handlers** (`board.js`, `colour-picker.js`, `text-editor/session.js`, `command-bar.js`, `connect-bar.js`, `reference-search.js`, `expression-editor.js`, `name-input.js`). Also removes duplicate `isTextField`/`typing`/`TEXT_ENTRY`/`typingTarget` predicates (4 copies, with `main.js` missing `select`).
3. **`Combobox` (filterable keyboard list):**
   Replaces 4 separate `ArrowUp`/`ArrowDown`/`Enter`/`Escape`/hover-sync/blur-guard + multi-word filter implementations (`command-bar.js`, `connect-bar.js`, `reference-search.js`, `font-picker.js`).
4. **Standard Controls + Reactive Helpers (`ScrubInput`, `Segmented`, `Disclosure`, `persistedSignal`, `perIdMemo`):**
   Replaces 4 segmented switches (`ThemeSwitch`, `EdgeShapeSwitch`, `typography:segmented`, `ModeSwitch`), 4 collapsible disclosure groups (`inspector.js`, `outline.js`, `activity.js`, `history-slider.js`), 5 `localStorage` `try/catch` wrappers, duplicate `per`/`cached` `createRoot` memo caches (`readers.js` vs `board-routes.js`), duplicate `ports` memo (`board.js:1179` vs `board-routes.js:22`), and 4 inline `sameList`/`sameRecord` re-implementations.
5. **Single `api` client + `GET /api/bootstrap`:**
   Replaces 6 ad-hoc `fetch` wrappers (`main.js`, `update-offers.js`, `history-actions.js`, `sign-in.js`, `share-dialog.js`, `history-restore.js`), repeated `/sign-in?next=` redirects (`account.js`, `link-banner.js`, `history-actions.js`), duplicate `/api/documents/<id>/access` fetches (`link-banner.js` + `channel.js`), and the 4-request Board startup waterfall (`/api/account`, `/api/trust`, `/api/radial-menu`, `/api/component-versions`).
6. **Unified `walkMarks(marks, backend)` renderer driver:**
   `app/renderers/canvas.js` (241 LOC) and `app/renderers/svg.js` (190 LOC) mirror each other across the 9-mark dispatch table, group transform pipeline (`translate` → `rotate` → `scale` → `matrix` → `clip`), gradient resolution, `textBox` bounds, and clip shapes (`outline` in `canvas.js` duplicates `draw` path commands), while `drawOverflow` in `app/text-editor/session.js:130-154` adds a 3rd SVG `<text>` renderer. Extracting `walkMarks` leaves Canvas and SVG as thin ~80-line adapters and eliminates the legacy `app/renderers/colour.js` CMYK shim.

Also split `app/style.css` (4,496 LOC) into modular per-surface stylesheets (`board.css`, `inspector.css`, `pages.css`, `overlays.css`) so non-board pages do not load Board/Inspector styles, and unify all 5 HTML pages onto the same `ui-sdk` + `importmap`.

---

### C. Core Graph & Evaluation Engine (`engine/`) — **Faster, Cleaner, ~50% Fewer Files**

1. **2-Stage Compile → Execute (`engine/graph.js` + `engine/evaluate.js`):**
   `core/evaluate.js` (741 LOC) currently has no compiled graph: even on 60 fps Clock playback (`evaluated === latest`, zero topology changes), every tick calls `evaluationEdges()` 3×, re-sorts all edges, re-discovers `functionDefinitions()`, re-checks `brokenReferences()`, and re-runs `kahn()`. `kahn()`, `downstream()`, `reachesItself()`, `packets()`, `forwardedHandles()`, `expressionFailures()`, and `passThrough()` perform $O(V \cdot E)$ / $O(V^2 \cdot E)$ linear scans; `expressionPacket()` runs twice per expression; `changedNodes()` uses `JSON.stringify`; `callFunction()` constructs synthetic sub-documents with `dirty = null`; and there is no early cut-off when an upstream node outputs an equivalent value.
   - **Fix:** Compile topology into `{ incoming, outgoing, topoOrder, cyclic, timedNodes, brokenByNode, functions }` only when topology/components change. Data-only edits and Clock ticks reuse the compiled IR, drop hot loops to $O(\text{degree})$, compare node data via structural-sharing identity + shallow equality, and skip downstream work via early cut-off.
2. **Edit & Path-Walker Primitives (`engine/edits.js`):**
   Consolidate 6 duplicated node/edge-rewiring loops (`replaceNodes`, `swapConnections`, `mergeNodes`, `renameNode`, `pasteNodes`, `duplicateNodes`) behind `remapGraph` + a single `idAllocator` (fixing existing ID-collision bugs in `pasteNodes` and `groupSelection`), extract `toggleFlag`, `replaceInputEdges`, and `upsert`, and unify the 4 separate `nodes`-operation path walkers (`withOwnedCoreNames`, `withHeldComponents`, `operationsError`, `reconcileOperations`).
3. **Collapse Shallow View Modules:**
   Merge `view-state.js` (98), `focus.js` (37), `opening-view.js` (32), `follow.js` (12), and (if kept) `view-level.js` / `pinned.js` into `engine/view.js`; merge `presence.js` (24) + `cursors.js` (43) into `engine/presence.js`.
4. **Enforce Zero-DOM / Zero-`app/` Dependencies:**
   Break existing reverse leaks (`core/text-letters.js` → `app/renderers/text-layout.js` and `core/text-handle.js` → `app/text-editor/session.js`) and keep DOM code (`handles.js`, `point-editor.js`, `text-handle.js`, `bitmap.js`, `image-size.js`) out of `engine/` and inside `sdk/`.

---

## 3. Day-1 ADR Architecture (Server, Sync, Versions, MCP)

**6,062 LOC across 57 files** (`worker/` 3,935 + `room/` 596 + `library/` 964 + `agent/` 507 + `migrations/` 60) reflects sequential evolution from ADRs 0001–0007 into ADRs 0014–0036. Rewritten from day 1 with all 36 ADRs known:

| Legacy ADR-Evolution Scar | Files / LOC Eliminated | Day-1 Clean Replacement |
|---|---|---|
| **ADR 0007 Snapshot+Log adapter strapped over Automerge** (`room/document-room.js` 396 + `worker/automerge-storage.js` 348 + `worker/do-storage.js` legacy SQLite migration): `commit()` applies ops via `core/operations.js`, JSON-roundtrips the entry, then re-applies the same ops via a duplicated `applyOperation` inside `Automerge.change`; holds duplicate state in JS + WASM; runs a dead log-replay loop; forces `DocumentObject` to punch through `room` 12+ times | Entire `room/` layer (~600 LOC) + ~200 LOC of impedance glue | **One pure `server/document-engine.js` (~280 LOC)** directly over Automerge (single-pass apply+inverse, per-account undo/redo, timeline/history views, diff/conflicts, restore, named versions, merge; unit-testable in memory with zero DOs). Incrementally cache decoded Automerge change metadata instead of scanning `getAllChanges` on every rebuild. |
| **Dual Metadata Store (`DocumentIndex` DO locally vs D1 in cloud):** Causes drifted `d1Store`/`indexStore`, duplicated `branchTree` SQL CTE vs `localTree` JS BFS, a 3rd `docs` table in `AccountSync`, local `radial_menu` in `AccountSync.meta`, and stubbed `() => []` offline Trust | `worker/document-index.js` (66), `indexStore`, `localTree`, local `radial_menu`/`trust` workarounds (~250+ LOC + 1 whole DO class) | **Use D1 in both local (`wrangler dev`) and cloud** with one `migrations/0001_schema.sql`. Drops 4 DOs to 3, eliminates local/cloud drift, and makes offline Trust caching (ADR 0020/0022) work automatically. |
| **Pre-ADR-0036 Core ID Reconciliation:** Because Core IDs originally hashed `parent`, servers split histories and required `parentedId` fallback, `core-files/` R2 index, 10k-step ancestor walk (`version-store.js`), `#shareCoreVersions`/`#shareCore`/`/share-core` (`document-object.js`), and `#sweepCore` (`account-sync.js`) | ~220 LOC across `version-store.js`, `document-object.js`, `account-sync.js`, `library-object.js` | **Core version ID = hash of files from byte 1.** Every server with the same Core files computes identical IDs automatically—zero backfill or sweep needed. |
| **Pre-ADR-0019 Bare Component Names & `/modules/` Alias:** `withOwnedCoreNames`, `repairBareCoreNames`, `#repairBareNames`, `isCore`, `findComponent`, runtime bare-catalog prefixing, `/modules/<id>/...` | ~150+ LOC across `core/component-versions.js`, `document-object.js`, `agent-tools.js`, `history-component-shape.js`, `component-versions.js` | **Always `owner/name` everywhere** (`core/rect`, never `rect`); one `/versions/<id>/...` route. |
| **Server-Side `acorn` AST Parser for Single-Node Restore:** `worker/history-component-shape.js` (113 LOC) bundles `acorn` into the Worker + 422 browser schema round-trip + `declaresHandlePort` regex in `library/library.js` | `history-component-shape.js` + `acorn` Worker bundle dep + 422 round-trip | **Store `{ schema, inputs, outputs, handles }` manifest metadata on the immutable Version record** when created. Also serves MCP schemas without a separate generated catalog JSON. |
| **Ad-Hoc Routing, Fake-URL DO Calls & Double Proxies:** 223-char `NEEDS_ACCOUNT` regex + double link-access dispatch in `worker/index.js`, 14 fake `stub.fetch("http://document/...")` routes, manual `x-account-*`/`x-role`/`x-owner`/`x-link` header scrubbing, `LibraryObject.run()` 23-command allowlist wrapped in a 2nd `Proxy` (`version-tree.js`), 3× `sha256` helpers, 3× bounded Map caches, trivial `r2-blobs.js`/`memory-blobs.js`/`accounts.js`/`short-memory.js`/`cloud-link.js` | ~250–300 LOC of routing & forwarding glue | **Declarative route table** with explicit auth policies (`public`, `optional`, `account`, `sessionOnly`) + **typed Workers RPC** on `DocumentObject` and `LibraryObject` (only `/ws` and `/sync` use `fetch`). |
| **4-Layer MCP Wrapper + ADR 0014 Headless Remnants:** `worker/mcp.js` → `agent/mcp-server.js` → `agent/tools.js` (8 method renames) → `worker/agent-tools.js`, multi-doc `agent/viewer-results.js` (`DOCUMENT = "document"` hack + regex Error `.code` workaround), plus headless remnants across 9 files | ~350 LOC across 9 files | **One `server/mcp.js` (~260 LOC)** calling typed `DocumentObject` / `LibraryObject` RPC and D1 directly; single-doc viewer RPC inside `DocumentObject`. |
| **13-File Scatter for History/Branches & 5-Channel `AccountSync`:** 9 tiny files (26–113 LOC) for ADR 0035, plus duplicated `#followPeer`/`#syncOnce` WS logic, `#descends` duplicate, and 4× record packing in `AccountSync`/`DocumentObject` | ~400–500 LOC | Core history/merge logic in `server/document-engine.js`, routes in `server/history.js` (~120 LOC), unified peer session in `DocumentObject`, and evaluate **on-open / on-demand** sync vs background polling for closed Documents. |

**Net server result:** **~6,062 LOC (57 files) → ~2,700–3,055 LOC (~14–15 files)**, **3 DOs instead of 4**, and **no `acorn` in the Worker**.

---

## 4. Clean-Sheet Rewrite Blueprint

### 4-Layer Architecture (Strict Unidirectional Dependencies)

```text
components/   ──▶  sdk/  +  ui-sdk          (declarative primitives; zero cross-component imports)
app/          ──▶  ui-sdk + sdk/ + engine/  (Board, Inspector, History, Pages, Renderers)
server/       ──▶  engine/                  (Worker, 3 DOs, D1, R2, Auth, Sync, MCP)
engine/       ──▶  (nothing)                (100% pure JS, DOM-free, platform-free)
```

### Proposed Module Inventory & Footprint

1. **`engine/` (~2,400–2,800 LOC, ~12 files):**
   `operations.js`, `graph.js` (compiled IR), `evaluate.js` (execution + early cut-off + ADR 0028/0034 handles flow), `expression.js` (parser + evaluator + `@`/`#` reference rewriting), `edits.js` (with `remapGraph` + `replaceInputEdges`), `containers.js`, `view.js`, `presence.js`, `optimistic-document.js`, `clock-step.js`, `trust.js`, `colour.js`.
2. **`server/` (~2,700–3,055 LOC, ~14–15 files + 1 D1 migration):**
   `migrations/0001_schema.sql`, `index.js` (declarative router), `auth.js`, `documents.js`, `settings.js`, `document-engine.js` (pure Automerge engine), `document-object.js` (DO), `history.js`, `versions.js` (content-addressed R2 store + manifest), `library.js`, `library-sync.js`, `zip.js`, `account-sync.js`, `mcp.js`, `docs.js`.
3. **`sdk/` (~2,400–2,800 LOC, ~10 files, mapped via import map):**
   `schema.js`, `handles.js`, `geometry.js`, `svg.js`, `point-editor.js`, `shader.js`, `three.js`, `stack-layout.js`, `text-layout.js`, `media.js`.
4. **`app/` (~4,200–5,000 LOC, ~20 files + split CSS):**
   `ui/` (`useDrag`, `Overlay` + Esc stack, `Combobox`, `Controls`, `api` + `/api/bootstrap`), `channel.js`, `board/` (thin reactive view over `engine/` + `useDrag`), `inspector.js`, `outline.js`, `history.js`, `renderers/` (`walkMarks` + thin Canvas/SVG adapters), `pages/` (`documents`, `account`, `settings`, `sign-in`).
5. **`components/` (~8,500–10,000 LOC):**
   One folder layout (`<name>/<name>.js` + `<name>.svg`), `owner/name` only, importing exclusively from `sdk/` and `ui-sdk`, with project-specific `wg-*` components kept outside Core.

**Total projected footprint:** **~18,000–21,000 LOC JS** (down from ~36,400 LOC JS — **~45–50% reduction**) with faster evaluation, single-pass server commits, unified local/cloud D1 storage, and zero legacy fallbacks.

### Execution Roadmap (Vertical Slices)

1. **Slice 1 — `engine/` first (pure + fast tests):** Build the 2-edge-kind Document model (`Wire` + `Expression`), `operations`, 2-stage `graph` + `evaluate` (early cut-off, ADR 0028/0034 handles), `expression`, and `edits`. Lock invariants with pure unit tests immediately.
2. **Slice 2 — `server/` (Automerge + D1 + typed RPC):** Build pure `document-engine.js` with in-memory tests (apply, per-account undo, history, restore, merge), then wrap in `DocumentObject`, unified D1 (`0001_schema.sql` local + cloud), content-addressed `versions.js` (with stored manifests), `library.js`, declarative `index.js`, and direct `mcp.js`.
3. **Slice 3 — `ui-sdk` + `app/` core shell:** Implement `useDrag`, `Overlay` + Esc stack, `Combobox`, `Controls`, `api` + `GET /api/bootstrap`, `channel.js`, `walkMarks` Canvas/SVG renderers, and a minimal `Board` + `Inspector` + `Documents` page.
4. **Slice 4 — `sdk/` proven against 10 anchor components:** Port 10 representative components (`rect`, `circle`, `text`, `path`, `group`, `frame`, `number`, `colour`, `repeat`, `shader`) to validate every `sdk/` seam before bulk-porting by family (shapes → stack/layout → shader effects → Three.js 3D → rich editors).
5. **Slice 5 — History/Branches UI + `AccountSync`:** Layer History scrubbing/Restore/Branches UI and Local↔Cloud sync onto the unified Automerge + D1 base.

### Guardrails Against Complexity Creep

- **One way to do each thing:** Extend an existing primitive (a Component, Expression, Handle, or Overlay) before introducing a new top-level concept to `engine/` or the Document schema.
- **Zero cross-component imports:** Shared component logic graduates into `sdk/` as a deep module, never as `../other-component/...` imports.
- **No dual modes:** One metadata store (D1), one component name format (`owner/name`), one UI stack (`ui-sdk`), and one DO call mechanism (typed Workers RPC).
