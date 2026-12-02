# Local Publisher v2 — Architecture & Rewrite Plan

_North-star architecture for the `rewrite` branch, distilled from [autopsy-findings.md](autopsy-findings.md), `GLOSSARY.md`, `docs/principles.md`, and ADRs 0001–0036._

---

## 1. Goals & Footprint Targets

Retain the graphics and relational power of Local Publisher while cutting codebase size by **~45–50%** (from ~36.4k LOC JS + 4.5k LOC CSS down to **~16.5k–19.5k LOC JS**), eliminating legacy pivot scaffolding, and making evaluation, UI, and server storage clean and modular:

- **Zero-build ES modules (ADR 0004):** Browser code runs as written with no bundler/transpiler, using vendored Solid (`h()`) and `@ui-sdk/web` (`browser/`).
- **2 Durable Objects instead of 4:** `DocumentObject` + `LibraryObject` (retiring `DocumentIndex` DO via unified D1 and retiring `AccountSync` DO via on-open sync + stateless manual `POST /api/sync`).
- **4 strictly layered modules** with unidirectional dependencies:

```text
components/   ──▶  sdk/  +  @ui-sdk/web     (declarative primitives; zero cross-component imports)
app/          ──▶  @ui-sdk/web + sdk/ + engine/
server/       ──▶  engine/                  (Worker, 2 DOs, D1, R2, Auth, Sync, MCP)
engine/       ──▶  (nothing)                (100% pure JS, zero DOM, zero platform deps)
```

---

## 2. Locked-In Domain Model

### A. Document Schema (4 Top-Level Maps, Automerge-Native)

No `ties`, no `variables`, no `clusters`, and no bare component names (`owner/name` everywhere from byte 1):

```js
{
  nodes: {
    [id]: {
      component: "core/rect",      // Always owner/name
      x: 100, y: 200,              // Board position
      width?: 240, height?: 180,   // Explicit size when applicable (Frame / Container)
      container?: "group-1",       // Optional parent Container id (ADR 0032)
      passThrough?: true,          // Optional bypass flag
      data: { ... },               // Schema-typed literal values only
    }
  },
  edges: {
    [id]: {
      // ONLY two source shapes:
      from: { node: "circle-1", output: "marks" }  // Wire
          | { expression: "@circle-1.x + 15" },    // Expression (=; holds @node.out & #node.field)
      to: { node: "frame-1", input: "marks" },
      order?: "a0",                // Fractional index per target input (ADR 0026)
      muted?: true,                // Treats edge as disconnected
      handles?: true | false,      // Explicit handle-editing override (default: true on marks, false on data)
    }
  },
  components: {
    "core/rect": "<version-id>",   // Immutable pinned versions (Core ID = hash of files from byte 1)
  },
  namedVersions: { ... },          // Log position bookmarks (ADR 0035)
}
```

- **No Variables:** Primitive nodes (`number`, `string`, `colour`, etc.) referenced via `=@accent.value` replace `create-variable` / `read-variable`.
- **Unified `@` / `#` / `=`:** An input holds a literal in `node.data`, a **Wire** (`{ node, output }`), or an **Expression** (`{ expression }`) typed with `=` where `@node.output` and `#node.field` live. Bare `=@circle.marks` passes non-primitive values straight through without arithmetic.
- **No Ties:** Clean auto-routed wires + Containers + `=` Expressions remove wire tangles without a third selectable Document primitive.

### B. View State (2 Modes + Customizable Filter Toggles, No Pinned Layer)

Per-viewer View state (ADR 0002) drops `view` mode, the 8-step `view-level` ladder, and `pinned`:

```js
{
  pan: { x: 0, y: 0 },
  zoom: 1,
  mode: "graph" | "tune",          // Only two modes
  selection: { nodes: [], edges: [] },
  spotlight: "frame-1" | null,
  spotlightLocked: true,
  filters: {                       // Independent UI toggles
    wires: "all" | "dim" | "none",
    ports: true | false,
    framesOnly: false,
    bareFrames: false,
    focus: "all" | "linked" | "neighbours" | "selected",
  },
  panels: { inspector: false, outline: false, history: false },
  historyPosition: null,
  nodes: { [id]: { ... } },        // Per-node view state (e.g. fold zoom)
}
```

- **Static Radial Menu:** Rings are derived statically from the unified Command list (no per-account DB customization or sync).

---

## 3. Unified First-Class Handle System (Visual + Value `editOutput`)

Pure data outputs, visual handles, and value inverse lenses are three clean top-level component exports (zero `Symbol.for`, zero per-tick `editOutput` closure allocations, zero legacy `handle` ports):

- **`transform(inputs, data, ctx)`:** Returns pure evaluated outputs only (e.g. `{ marks }` or `{ value }`).
- **`handle(inputs, data, outputs, ctx)`:** Optional visual Handle closure for Frame direct manipulation (`{ hit, move?, mount, matrix?, bounds?, wireMatrices? }`), propagating along marks edges and crossing subgraphs (ADRs 0028, 0034).
- **`editOutput(output, target, ctx)`:** Optional static inverse lens for Value Handles (`number`, `slider`, `slider2D`, `map`, `keyframes`, `dimension`, `string`, `markdown`), receiving `{ inputs, data, outputs, wired, time, stored }` and returning `{ input, value, part?, base?, merge?, skip? }`.
  - Respects `component.time && playing` automatically without per-handle flags.
  - Wired handle-editability (`edge.handles`) defaults to `true` on marks edges and `false` on data edges; the Board shows the handle toggle on any wire whose source exports `handle` or `editOutput`.

---

## 4. Unified Subgraph Engine (Functions Now, Conditionals & Loops Ready)

`engine/graph.js` compiles a Document into a `CompiledGraph` (rebuilt only on topology/component change, never on data edits or Clock ticks) containing `incoming` (pre-sorted by `order`), `outgoing`, `topoOrder`, `cyclic`, `timedNodes`, `brokenByNode`, and pre-compiled `subgraphs: Map<id, CompiledGraph>`.

`engine/evaluate.js` exposes one recursive evaluator:

```js
evaluateGraph(compiledGraph, { args, resources, time, prev }) → { outputs, handles, results }
```

- **Top-level Document:** `evaluateGraph(rootGraph, ...)` with shallow output comparison for **early cut-off** and `old === now` structural-sharing checks.
- **Function calls (`apply-function`):** `evaluateGraph(fnSubgraph, { args })` with automatic ADR 0034 Handle crossing and zero per-call graph re-compilation.
- **Future `for` / `if` readiness:** Loop and conditional constructs can later invoke `evaluateGraph` over a compiled subgraph (with `{ index, item }` or lazy branch selection) and inherit Handle crossing without re-architecting the evaluator.

---

## 5. UI (`@ui-sdk/web` + Solid `h()`) & Component `sdk/`

- **UI Layer (`vendor/ui-sdk/` + `app/`):**
  - Vendor the zero-build browser bundle of `@ui-sdk/web` from `../ui/packages/web/browser/` (`web.js` autoloader, chunks, `web.css`) across all 5 HTML pages (`index`, `documents`, `account`, `settings`, `sign-in`).
  - Replace ad-hoc dialogs, popovers, Escape stacks, comboboxes, `@`/`#` autocomplete (`<ui-trigger-menu>`), color picker (`<ui-color-picker>`), resizers (`<ui-resizable>`), switches (`<ui-segmented-control>`), collapsibles (`<ui-collapsible>`, `<ui-tree>`), scrub/sliders (`<ui-number-input>`, `<ui-slider>`, `<ui-timeline>`), `localStorage` prefs, shortcuts, and toasts with `@ui-sdk/web`.
  - Keep `app/ui/use-drag.js` (one pointer-capture drag lifecycle for Board, Handles, and Displays), `app/ui/api.js` (one fetch wrapper + `GET /api/bootstrap`), thin Solid `h()` views, modular per-surface CSS, and a single `walkMarks(marks, backend)` driver for thin Canvas and SVG renderers.
- **Component SDK (`sdk/`):**
  - `schema.js` (auto-derive `inputs` from `schema` + `strokeStyle`, `boxTransform`, `effectCanvas`, `focusOrigin`, `sceneCamera`, `typography` presets + generic `reconcile` field hook), `handles.js` & `lens.js`, `geometry.js` (single 2D matrix/bounds/curve/polyline/arc/rings module), `svg.js` (unified `walkSvgTree`), `point-editor.js` (adapter-based path/polygon editor), `shader.js` (declarative effects + GLSL chunks + texture cap), `three.js` (offscreen renderer + `OrbitStageDisplay`), `stack-layout.js` (unified `rows`/`columns`), `text-layout.js` + `text-editor/` (ProseMirror model + caret view), `media.js` (bitmap, CORS pixel sampler, font loader).
- **Components (`components/`):** Uniform `<name>/<name>.js` + `<name>.svg` folders, `owner/name` only, project-specific `wg-*` kept outside Core.

---

## 6. Server, Versions & Sync (Day-1 ADR Alignment)

- **Pure `server/document-engine.js`:** Automerge-native single-pass apply+inverse, per-account undo (ADR 0021), incrementally cached decoded history timeline, diff/conflicts, restore, named versions, and merge (deletes the entire `room/` dual-state / double-apply adapter).
- **Unified D1 (`migrations/0001_schema.sql`):** Same D1 schema in both `wrangler dev` local mode and cloud mode (deletes `DocumentIndex` DO and enables offline Trust caching).
- **Content-addressed `server/versions.js`:** Core version ID = hash of files from byte 1 (deletes ADR 0036 backfill/sweep machinery). Immutable version records store `{ schema, inputs, outputs, handles, time }` manifests at publish time (deletes `acorn` AST parsing, `history-component-shape.js`, and 422 round-trips).
- **Declarative `server/index.js` + Typed Workers RPC + Direct `server/mcp.js`:** Route table with explicit auth policies, `GET /api/bootstrap`, typed RPC on `DocumentObject` and `LibraryObject` (only `/ws` and `/sync` use `fetch`), and a single direct MCP server (no 4-layer wrapper, no headless client remnants).
- **Sync:** `DocumentObject` syncs live via Automerge WebSocket while open; `POST /api/sync` (manual "Sync" button) diffs local vs cloud metadata, runs `syncOnce()` on changed Documents only, syncs Library 3-way drafts/versions, refreshes Trust, and reports results via toast.

---

## 7. Build Order & Tracker

Implementation is broken into 14 tracer-bullet tickets in `.scratch/v2-rewrite/issues/` (spec at `.scratch/v2-rewrite/spec.md`), built on the `rewrite` worktree (`../local-publisher-rewrite`).
