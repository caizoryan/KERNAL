# Local Publisher v2 Rewrite

Status: ready-for-agent

## Problem Statement

Local Publisher has accumulated ~36.4k lines of JavaScript and ~4.5k lines of CSS across 250+ files. Sequential pivots across 36 ADRs left overlapping concepts (four untyped edge source shapes, Variables alongside `@`/`#`/`=` references, Ties as a third selectable primitive, an 8-level view grid plus a separate screen-space pinned layer, and three coexisting Handle models), heavy UI/component duplication (imperative DOM builders beside Solid hyperscript, 18+ separate drag state machines, 78 components repeating schema as inputs, copy-pasted shader/3D/geometry plumbing), and server impedance mismatches (a Snapshot+Log room layer double-applying every Transaction over Automerge, dual D1 vs `DocumentIndex` metadata stores, pre-ADR-0036 Core ID backfill sweeps, `acorn` AST parsing in the Worker, fake-URL Durable Object HTTP forwarding, and a 4-layer MCP wrapper). Maintaining or extending the system (such as adding future conditionals and loops) requires touching too many coupled files.

## Solution

Rewrite Local Publisher cleanly on a `rewrite` branch worktree around four strictly layered modules (`engine/` → `server/` & `app/` → `sdk/` & `@ui-sdk/web` → `components/`), retaining almost all current graphics, relational, rich-text, SVG-editing, collaboration, history/branching, and MCP capabilities while cutting complexity roughly in half:

- **Simpler Graph & Board Model:** Keep only two edge kinds (`Wire` and `Expression`), drop Variables and Ties, replace `@`/`#` standalone edges with `=` Expressions (supporting bare pass-through like `=@circle.marks` as well as `@node.output` and `#node.field`), collapse the Board into two modes (`graph` and `tune`) with customizable filter toggles and optional Spotlight, and remove the `pinned` layer.
- **Unified First-Class Handles & Subgraphs:** Keep visual marks-carried Handles (ADRs 0028, 0034) and Value Handles (`editOutput`) as clean top-level component exports alongside `transform`, and unify evaluation around a 2-stage compiled `CompiledGraph` + recursive `evaluateGraph` supporting Functions now and future `if`/`for` subgraphs without core rewrites.
- **Zero-Build `@ui-sdk/web` + Component `sdk/`:** Vendor the zero-build browser bundle of `@ui-sdk/web` across all pages and panels, unify drag gestures and Canvas/SVG mark traversal, and provide a version-stable `sdk/` (auto-derived `inputs`, presets, handles/lenses, geometry, SVG tree, point editor, shader effects, Three.js stage/runtime, stack layout, text layout/editor, media).
- **Day-1 Automerge + D1 + 2-DO Server:** Replace the 4-layer server stack and 4 DOs with a pure Automerge `document-engine`, unified D1 in both local and cloud modes, 2 DOs (`DocumentObject` + `LibraryObject`), file-hash Core version IDs, stored version manifests (no `acorn`), declarative routing with typed Workers RPC, direct MCP, live on-open sync, and a manual "Sync" button (`POST /api/sync`) that diffs and syncs changed Documents, Library, and Trust on demand.

## User Stories

1. As a creator, I want to add nodes, connect wires between outputs and inputs, and type `=` expressions using `@node.output` and `#node.field` (including bare `=@circle.marks` pass-throughs) in the Inspector, so that all dynamic connections work through one consistent mechanism without separate Variable nodes or standalone `@`/`#` edge modes.
2. As a creator, I want an Expression with a missing node or incompatible kind to fall back cleanly to the node's own data and automatically reconnect when a matching node is created or renamed, so that broken references never crash the graph.
3. As a creator, I want to arrange nodes in nested Containers on an uncluttered Board without managing manual wire Ties or a separate pinned-node layer, so that organizing graphs stays fast and predictable.
4. As a creator, I want to switch between Graph mode and Tune mode (with Spotlight backdrop and Outline) and toggle independent view filters (wire visibility/dimming, port names, frames-only, bare frames, focus isolation), so that I can tailor what the Board shows without navigating a rigid 8-step grid.
5. As a creator, I want to drag, resize, rotate, and group-move visual marks directly inside any editable Frame, enter nested Groups and SVG elements by double-clicking, and press Escape to step back out, so that direct manipulation feels natural.
6. As a creator, I want dragging a Handle in a Frame or scrubbing downstream values to propagate edits upstream through Value Handles (`number`, `slider`, `slider2D`, `map`, `keyframes`, `dimension`, `string`, `markdown`) while respecting handle-mute toggles and live playback locks, so that I can shape upstream parameters directly from the artwork.
7. As a creator, I want to group subgraphs into reusable Functions with arguments and returns, call them multiple times, and drag a call's rendered Handles in a Frame to edit the shared body, so that parametric repetition stays interactive.
8. As a creator, I want to double-click a text node inside a Frame to type, select, navigate with IME/clipboard, and style Runs via the Inspector and colour picker while seeing the exact Frame render, so that typography editing matches exported output pixel-for-pixel.
9. As a creator, I want to import SVG drawings into an `svg` node, enter it to select/move/delete individual shapes, and enter paths or polygons to edit Anchors, Control points, corner/smooth tangents, and pen segments directly on the Frame, so that vector illustration and parametric graphics coexist.
10. As a creator, I want to use generative 2D/3D, shader, layout (`rows`/`columns`), and animation (`keyframes`, `mp4`) components built cleanly on the shared SDK and export PNG/SVG/MP4 frames accurately, so that all existing creative capabilities remain available.
11. As a component author or agent, I want components to live in uniform `owner/name` folders importing only from the runtime SDK and `@ui-sdk/web`, with `inputs` derived automatically from `schema` and immutable version manifests recorded at publish time, so that writing and maintaining components requires minimal boilerplate.
12. As a collaborator, I want edits to apply optimistically in the browser, sync live through `DocumentObject` via Automerge, support per-account Undo that preserves others' newer changes, and enforce Roles, link access, API key restrictions, and component Trust gates, so that multi-user and agent workflows stay safe.
13. As a creator, I want to scrub the Document's History timeline in read-only mode, Restore the whole Document or a single node as a new Transaction, create and switch Branches, and preview Automerge merges before landing them, so that experimentation never risks losing work.
14. As an offline/local user, I want my local `wrangler dev` server to share the same D1 metadata and Trust behaviour as the cloud, sync open Documents live, and give me a manual Sync button that detects and syncs changed Documents, Library files/versions, and Trust records without background polling.
15. As an AI agent connecting via MCP, I want tools to inspect Documents, schemas, evaluated outputs, browser screenshots, view states, and Library files, and to apply Transactions and Undo directly, so that I can collaborate alongside a human viewer cleanly.

## Implementation Decisions

- **Pure `engine/` Layer (Zero DOM, Zero Platform Dependencies):**
  - Immutable structural-sharing Operations (`set`, `insert`, `remove` at path) plus a single shared op-applier contract usable both immutably in `engine/` and against Automerge drafts on the server.
  - **2-Kind Edge Model:** `edge.from` is strictly `{ node, output }` (Wire) or `{ expression }` (Expression). Expressions support numbers, quoted strings, hex/CSS colours, `@node.output`, `#node.field`, arithmetic, and built-in math/colour functions, plus bare `=@node.output` / `=#node.field` pass-through for any value kind (including `marks`).
  - **Compiled Graph IR & Subgraph Evaluator:** Topology compilation (`incoming` pre-sorted by `order`, `outgoing`, `topoOrder`, `cyclic`, `timedNodes`, `brokenByNode`, pre-compiled `subgraphs`) runs only when nodes, edges, or component versions change. Data-only edits and Clock ticks reuse the compiled IR, perform structural-sharing identity + shallow equality checks for early cut-off, and evaluate Functions (and future `if`/`for` constructs) via one recursive `evaluateGraph(compiledGraph, context)` seam.
  - **First-Class Component Exports & Handle Routing:** Components export pure `transform`, optional visual `handle`, and optional static `editOutput(output, target, context)` alongside `schema`, `outputs`, `handles`, and `time`. `routeHandleEdits` and `blockedHandleInputs` query `component.editOutput` on demand without allocating closures during evaluation or using `Symbol.for`. `edge.handles` overrides muting (default `true` on `marks` wires, `false` otherwise).
  - **Graph Edits & View State:** `edits` builds on shared `remapGraph`, `idAllocator`, `replaceInputEdges`, and `toggleFlag` primitives plus a generic schema-driven field `reconcile` hook (keeping Rich Text `runs` sync logic out of `engine/`). `view` manages `pan`, `zoom`, `mode` (`"graph" | "tune"`), `selection` (`nodes`, `edges`), `spotlight`, `spotlightLocked`, `filters`, `panels`, `historyPosition`, and per-node view state.

```js
// Prototype/Decision Shape: Document & View State
Document = {
  nodes: { [id]: { component: "owner/name", x, y, width?, height?, container?, passThrough?, data } },
  edges: { [id]: { from: { node, output } | { expression }, to: { node, input }, order?, muted?, handles? } },
  components: { ["owner/name"]: "<version-id>" },
  namedVersions: { [id]: { name, heads, author, createdAt } },
}

ViewState = {
  pan: { x: 0, y: 0 }, zoom: 1, mode: "graph" | "tune",
  selection: { nodes: [], edges: [] }, spotlight: null, spotlightLocked: true,
  filters: { wires: "all" | "dim" | "none", ports: true, framesOnly: false, bareFrames: false, focus: "all" | "linked" | "neighbours" | "selected" },
  panels: { inspector: false, outline: false, history: false },
  historyPosition: null, nodes: {},
}
```

- **Zero-Build `@ui-sdk/web` + Solid `h()` Frontend & Renderers:**
  - Vendor the prebuilt zero-build `@ui-sdk/web` browser bundle (autoloader, per-component chunks, `web.css`) alongside Solid and ProseMirror model modules, exposed via import maps on all five HTML pages (`index`, `documents`, `account`, `settings`, `sign-in`).
  - Use `@ui-sdk/web` custom elements (`<ui-overlay-host>`, `<ui-dialog>`, `<ui-alert-dialog>`, `<ui-popover>`, `<ui-command>`, `<ui-combobox>`, `<ui-trigger-menu>` for `=` `@`/`#` autocomplete, `<ui-color-picker>`, `<ui-resizable>`, `<ui-segmented-control>`, `<ui-collapsible>`, `<ui-tree>`, `<ui-number-input>`, `<ui-slider>`, `<ui-timeline>`, `<ui-toast-region>`, preferences, and shortcuts) for uniform accessible UI and single LIFO dismissal.
  - Centralize pointer-capture drag gestures in one `useDrag` primitive used across Board interactions, Handles, and Displays, and centralize HTTP/session calls in one `api` client backed by `GET /api/bootstrap`.
  - Unify Canvas 2D and SVG rendering behind a single `walkMarks(marks, backend)` driver reading one shared baseline-accurate `text-layout` engine. Split stylesheets by surface (`tokens`, `board`, `inspector`, `pages`).

- **Runtime Component SDK (`sdk/`) & Uniform Components:**
  - Map `sdk/` via import map so components have zero cross-component relative imports and one uniform `<name>/<name>.js` + `<name>.svg` folder structure.
  - Provide deep `sdk/` modules for: derived `inputs` & schema presets (`schema`), visual handles & inverse lenses (`handles`, `lens`), 2D matrices/bounds/curves/polylines/rings (`geometry`), unified SVG tree traversal/serialization (`svg`), adapter-based path/polygon point editing (`point-editor`), declarative WebGL shaders + GLSL chunks with bounded texture budgets (`shader`), Three.js offscreen runtime + orbit stage display (`three`), axis-parameterized stack layout (`stack-layout`), baseline text layout + ProseMirror caret/view (`text-layout`, `text-editor`), and media/pixel/font helpers (`media`).
  - Keep project-specific components (`wg-*`) outside Core.

- **Day-1 Server, Versions, Sync & MCP (2 DOs + Unified D1):**
  - **Pure Automerge Document Engine:** Replace the Snapshot+Log room adapter with one Automerge-native engine handling apply+inverse in a single pass, per-account undo (ADR 0021), incrementally cached decoded change timelines, diff/conflicts, single-node/whole-doc restore, named versions, and merges.
  - **2 Durable Objects + Unified D1:** Run the exact same D1 schema (`user`, `session`, `account`, `verification`, `documents`, `roles`, `trust`, `api_keys`) locally under `wrangler dev` and in the cloud; eliminate `DocumentIndex` DO and `AccountSync` DO. Keep `DocumentObject` (SQLite Automerge persistence, hibernating `/ws` & `/sync`, presence/view-states, single-doc viewer RPC, live cloud link when open) and `LibraryObject` (VFS drafts + version tree).
  - **Versions & Manifests:** Core version IDs are content hashes of their files from byte 1 (`["core", component, fileHashes]`), eliminating Core backfill/sweep logic. Immutable Version records store `{ schema, inputs, outputs, handles, time }` metadata when published, eliminating `acorn` AST parsing and 422 schema round-trips.
  - **Declarative Routing, Typed RPC & Direct MCP:** Replace regex/if-cascade routing, fake-URL `stub.fetch`, and `x-*` header forwarding with a declarative auth-policy router and typed Workers RPC on `DocumentObject` and `LibraryObject`. Serve MCP directly over typed DO RPC + D1 without multi-layer wrappers or headless-client fallbacks.
  - **Manual "Sync All":** `POST /api/sync` diffs local vs cloud D1 metadata, syncs only Documents whose heads or existence differ, syncs Library drafts/versions, refreshes Trust, and returns a summary for UI toast feedback.

## Testing Decisions

- **Test through external interfaces / seams, not internal helpers:**
  - **`engine/` seam:** Pure unit tests driving `applyTransaction`, `compileGraph` + `evaluateGraph` (including early cut-off, Expressions, `if`/`for`-ready subgraphs, and visual/value `editOutput` handle routing), `edits`, and `view` with frozen immutable Documents.
  - **Server Document Engine seam:** Pure in-memory tests (no Durable Object runtime required) verifying single-pass Automerge apply, per-account undo across concurrent authors, timeline reconstruction, single-node/whole-doc restore, and branch merge previews/conflicts.
  - **Worker / DO / D1 / MCP integration seam:** Tests via Worker HTTP/WebSocket handlers and local D1 verifying auth/roles/link-access, version publishing & file-hash Core IDs, Trust gates, live WebSocket edits, `POST /api/sync` diff-sync, and MCP tool round-trips.
  - **Renderer & Geometry seam:** Pure tests for `walkMarks` SVG output, baseline `text-layout`, `sdk/svg`, `sdk/geometry`, and `sdk/point-editor` adapters, plus browser/DOM smoke checks for `@ui-sdk/web` integration, Handle drags, and rich text editing.

## Out of Scope

- Variables (`create-variable`, `read-variable`) and standalone `@`/`#` non-expression edge types.
- Ties (`ties` map, tie-bundling layout, tie cutting/dragging).
- Pinned nodes layer and the 8-level arrow-key View Mode (`view-level`).
- Per-account customizable Radial Menu storage/sync (Radial Menu is statically derived from Commands).
- Background polling `AccountSync` DO for closed Documents, previews, and radial menu state.
- Headless Playwright client fallbacks (ADR 0014).
- Concrete node/UI design for `if` conditionals and `for` loops (only the reusable `CompiledGraph` / `evaluateGraph` subgraph seam is built now).
- Inclusion of campaign/project-specific components (`wg-chain`, `wg-person`) inside Core.
- Migrating pre-ADR-0015 legacy SQLite blobs or pre-ADR-0019 bare component names.

## Further Notes

- The `rewrite` branch will be developed in a dedicated git worktree (`../local-publisher-rewrite`) branched off `main`, keeping `main` runnable as a read-only reference for component math, visual tokens, and behavior recovery.
- Companion documents: `docs/autopsy-findings.md` (full audit of current repo) and `docs/v2-plan.md` (concise architecture overview).
