# Architecture, Simplification & Rewrite Planning Summary

_Comprehensive summary of the codebase audit and architecture discussion (companion to `docs/cleanup-and-simplification-plan.md`). No existing code was modified._

---

## 1. Repository Audit & How We Got Here

Local Publisher has a strong, coherent domain model (`GLOSSARY.md`, `docs/principles.md`, 172 test files / ~19.8k lines of tests), but its implementation reflects **three major architectural pivots** recorded across ADRs 0001–0036:

1. **Server & Sync Pivot (ADRs 0001–0007 → 0014–0016, 0025):** Local Node server + `document.json`/`log.jsonl` files + headless Playwright client → single Cloudflare Worker + Durable Objects + Automerge CRDT + D1/R2 + offline Local-to-Cloud sync.
2. **Component & Account Pivot (ADRs 0017–0024, 0036):** Flat on-disk components → versioned `owner/name` virtual file system (Library DO + R2 content-addressed blobs) + per-Document pinned versions + Better Auth + Trust gate.
3. **Interaction & Graphics Pivot (ADRs 0008, 0027–0035):** Separate Handle edges → Handles traveling on marks edges & crossing function calls; Clusters → Containers; plain text → ProseMirror/Runs; SVG string → SVG element tree; Expressions; History/Restore/Branches.

**Core diagnosis:** The domain model and principles are sound, but the codebase still carries the scaffolding, dead branches, and adapter layers of every superseded pivot.

### Codebase Footprint

| Directory | Files | Lines / Size | Key Observations |
| --- | ---: | ---: | --- |
| `app/` | 67 | 13,661 lines | `style.css` (4,496), `board.js` (1,909), `inspector.js` (454), `channel.js` (406) |
| `core/` | 58 | 7,870 lines | Clean, pure, DOM-free; `edits.js` (819), `evaluate.js` (741) |
| `worker/` | 33 | 3,960 lines | `document-object.js` (768), `account-sync.js` (563), `automerge-storage.js` (348), `index.js` (255) |
| `room/` | 7 | 602 lines | Pre-Automerge/pre-Worker room adapter still sitting between `DocumentObject` and `AutomergeStorage` |
| `library/` | 5 | 964 lines | VFS Library, R2 version store, 3-way draft sync |
| `agent/` | 3 | 563 lines | MCP server, agent tools, viewer RPC bridge (still has headless fallback code) |
| `components/` | 156 | 13,986 lines | 38 flat `.js` + 62 folders + 3 empty dirs + campaign-specific `wg-*` inside Core |
| `test/` | 178 | 19,823 lines | 172 `.test.js` files + helpers |
| `documents/` | — | **44 MB** | Completely dead legacy ADR 0007 `document.json`/`log.jsonl` folders |
| `.scratch/` | — | **15 MB** | Historical specs, prototypes, and audit reports |

---

## 2. Dead Weight & Evolutionary Scars (Immediate Pruning)

- **Dead files & repo bloat:** `documents/` (44 MB, zero production readers), empty component directories (`components/maquette-binding/`, `components/maquette-section-state/`, `components/zz-fixture/`), scattered `.DS_Store` files, and finished specs in `.scratch/` (15 MB).
- **Headless client remnants (superseded by ADR 0014):** Still threaded through 9 production files (`agent/viewer-results.js` queues & fallback, `room/document-room.js` `headlessConnections`, `app/main.js` `?headless` & `window.__publisherSetView`, `worker/mcp.js` `{ headless: false }`, plus residual flags in `worker/document-object.js`, `agent/tools.js`, `agent/mcp-server.js`, `app/channel.js`, `app/board.js`).
- **Retired Node-server / non-versioned paths (superseded by ADRs 0016–0018):**
  - `app/main.js` still branches on `versioned` in ~10 places.
  - `app/components.js`: `loadComponents()` is dead; only `withIcon()` is used.
  - `/api/components` and `worker/generated/components.json` are only used as a dev healthcheck and in one worker test.
  - `/modules/<id>/...` legacy alias beside `/versions/<id>/...`.
- **One-off migration & dual-naming compat:** `worker/do-storage.js` `migrateLegacy()` for pre-Automerge SQLite tables; dual bare/owned component naming (`core/component-versions.js`).

---

## 3. Server & Architecture Simplifications

1. **Collapse the 4-layer Server Document Stack (~1,592 lines):**
   `worker/document-object.js` → `room/document-room.js` → `worker/automerge-storage.js` → `worker/do-storage.js`.
   Because `automerge-storage.js` impersonates the old ADR 0007 `{ load, appendLog, saveSnapshot }` interface, **every Transaction is applied twice** (once via `applyWithInverse` in `document-room.js`, JSON-roundtripped, then re-applied via a duplicated `applyOperation` inside `Automerge.change`), and both plain JS state and the Automerge WASM copy live in memory simultaneously.
   - **Target:** One Automerge-native Document engine + a separate lightweight ephemeral Presence/Views module, sharing one operation-applier contract with `core/operations.js`.
2. **Unify Local & Cloud Metadata on D1 (Delete `DocumentIndex` DO):**
   `worker/document-store.js` maintains `d1Store` (cloud) and `indexStore` (`worker/document-index.js` DO in local mode), which have drifted. Since `wrangler dev --persist-to .local-state` already runs D1 locally, use D1 in both modes (seeded with one local account row) and delete `DocumentIndex`.
3. **Replace Ad-Hoc Routing in `worker/index.js`:**
   Replace the 255-line regex/if-cascade (`NEEDS_ACCOUNT`, `PAGES`, duplicated `x-*` header stripping) with a tiny (~60-line, zero-dep) declarative route table with explicit auth policies (`public`, `optionalAccount`, `account`, `sessionOnly`, `apiKeyOnly`) and one `forwardToDocumentDO()` helper.
4. **Isolate Peer Sync (`worker/peer-sync.js`):**
   Extract `#followPeer`, `#syncOnce`, and `#shareCore` out of `worker/document-object.js`, and review whether background polling of closed Documents/previews/radial-menu in `worker/account-sync.js` (563 lines) can be simplified.
5. **Standardize `components/` and Slim Down Core:**
   Pick one layout convention (removing `components/icons/` indirection) and move campaign-specific components (`wg-chain.js`, `wg-person/`) out of `core/`.

---

## 4. Deep Dive: Evaluation (`core/evaluate.js`)

`core/evaluate.js` (741 lines) is conceptually strong (pure, DOM-free, deterministic, error-isolating), but mixes **7 responsibilities** and has major structural performance bottlenecks:

### Current Bottlenecks
1. **No compiled/cached graph:** Even on 60 fps Clock playback (`evaluated === latest`, zero topology change), every tick calls `evaluationEdges()` **3 times**, re-sorts all edges, re-discovers `functionDefinitions()`, re-checks `brokenReferences()`, and re-runs topological sort (`kahn()`).
2. **`O(V · E)` linear scans everywhere:** `kahn()`, `downstream()`, `packets()`, `forwardedHandles()`, and `expressionFailures()` linearly scan all edges per node instead of using adjacency lists.
3. **Duplicate per-node work:** Expression edges call `expressionPacket()` **twice** (once in `packets()`, once in `expressionFailures()`). `brokenReferences()` rescans all edges after `liveEntries()` already computed `brokenReason()`.
4. **No early cut-off:** Dirtiness is purely static/topological before execution; an upstream node producing identical output still triggers full downstream re-evaluation and redraws.
5. **`JSON.stringify` in hot paths:** Used in `changedNodes()` (instead of structural-sharing identity checks + shallow compare) and `referenceKey()`.
6. **Uncached `callFunction()`:** Constructs a synthetic sub-document and calls `run()` with `dirty = null` on every call site, re-compiling the function body and re-running `evaluationEdges()` twice per call.
7. **Legacy & tangled concerns:** Pre-ADR-0028 `declaresHandlePort` compatibility and unenumerable property smuggling (`Object.defineProperty(packet, "source", ...)`).

### Proposed Clean Architecture (2-Stage Compile → Execute)
Split into 3 small modules:
1. **`core/graph.js` (Compiled Graph IR):** Rebuilt *only* when topology or components change (never on data-only edits or Clock ticks). Stores `incoming` (pre-sorted by `order`), `outgoing` adjacency lists, `topoOrder`, `cyclic`, `timedNodes`, `brokenByNode`, and pre-compiled `functions` subgraphs. Drops `downstream()`, `packets()`, and `forwardedHandles()` from `O(V · E)` to `O(degree)`.
2. **`core/evaluate.js` (Execution, Early Cut-Off & Resources):** Data-only fast path reusing `CompiledGraph`; single-pass expression evaluation; dynamic `dirty` propagation along `topoOrder` with shallow output equality for early cut-off; memoized/pre-compiled function calls.
3. **`core/handle-flow.js`:** Isolated handle propagation (`ownHandleApart`, `forwardedHandles`, `levelChildren`, `callHandles`), dropping legacy `declaresHandlePort`.

---

## 5. Other Open Performance Wins

*(Structural sharing, per-id memos, skipping empty `onResults`, and canvas reuse are already fixed since the Nov 9 perf audit.)* Still open:
- **`components/union.js`:** `handle.mount().bounds()` recomputes `outline()` a second time on every mount/drag.
- **`components/intersections/intersections.js`:** Zero caching of `markShapes()` or pairwise polygon clipping.
- **`components/accordion/` & `components/ribbon/`:** `layoutSheet()` allocates fresh arrays every evaluation, busting GPU texture caches on every Clock frame.
- **`components/shader/shader-gl.js`:** Unbounded `width * resolution` pixel budgets (20–30+ MP textures) and redundant upstream rasterization across shader chains.
- **Startup waterfall (`app/main.js`):** Combine `/api/account`, `/api/trust`, `/api/radial-menu`, and `/api/component-versions` into one `GET /api/bootstrap`.
- **Automerge history scans (`worker/automerge-storage.js`):** Incrementally cache decoded change metadata instead of calling `Automerge.getAllChanges` + `decodeChange` on every rebuild.

---

## 6. Runtime Stack Decision: Solid vs. Effect-TS

**Conclusion: Keep Solid + plain ES modules; do not add Effect-TS.**

- **Different problems:** Solid handles fine-grained DOM reactivity; Effect-TS is a TypeScript typed-error/concurrency/DI runtime.
- **Solid is more than good enough:** Already vendored as 3 tiny static ES modules (ADR 0004); past UI lag came from whole-document deep copies, not Solid.
- **Evaluation:** Synchronous 60 fps DAG execution needs a plain-JS `CompiledGraph` + early cut-off; fiber/Effect scheduling overhead would make it slower and heavier.
- **Worker / Durable Objects:**
  - Without TypeScript (ADR 0004 no-build rule), you lose ~80% of Effect’s value (compile-time `Effect<A, E, R>` tracking) while paying 100% of its runtime/ceremony/bundle cost.
  - Cloudflare Durable Object hibernation evicts in-memory fibers—scheduling still has to live in persisted `dues` + `alarm()`.
  - `worker/` complexity comes from 4 stacked Document adapters and dual metadata stores, not missing monadic effects.
- **Zero-build type safety alternative:** If static checking is desired later, **JSDoc + `tsc --noEmit`** adds type safety with zero runtime dependencies and zero build step.

---

## 7. Modular UI Layers & Vendoring `@ui-sdk/web` (`../ui`)

Goal: Make the editor UI modular so users and agents can write custom UI layers (panels, overlays, toolbars, custom inspectors) the same way they write Components.

### Why Vendoring a Curated Subset of `@ui-sdk/web` Works Well
- **Preserves ADR 0004 (no build step):** Unlike `@ui-sdk/solid` (which is `.tsx` and requires Solid’s JSX compiler), `@ui-sdk/web` ships standalone browser ES module bundles (`browser/` / `dist/`) that can be vendored into `vendor/ui-sdk/` just like `vendor/solid/` and `vendor/prosemirror/`.
- **Framework-agnostic for custom UI layers:** Web Components work inside Solid’s `h(...)` *and* inside vanilla DOM or any other custom layer authors write.
- **Unstyled / headless:** Styled directly with `app/tokens.css` (preserving Principle 9).
- **Agent-native:** Built specifically for agents to author and drive UIs (with `docs/llms.txt` and `custom-elements.json`).
- **Curate, don’t vendor all 50+:** Only vendor the ~12–18 primitives actually needed (`color-picker`, `command`, `combobox`, `autocomplete`, `number-input`, `slider`, `popover`, `dialog`, `alert-dialog`, `menu`, `collapsible`, `resizable`, `tree`, `tabs`, `select`, `segmented-control`, `switch`, `toggle`, `toolbar`, `tooltip`).

### Clean Boundary
- **`@ui-sdk/web`:** UI widget behaviors & chrome (focus trapping, keyboard nav, popups, dialogs, pickers, scrubbers, ARIA).
- **Solid + Canvas/SVG:** The 60 fps Board itself (pan/zoom, nodes, edges, ties, Handles, Frame).
- **First-party `EditorContext` (`app/ui-sdk.js`):** Thin domain bridge exposing read-only memos (`read`, `results`, `view`, `components`, `clock`), the two write doors (`transact`/`preview` and `setView`), coordinate helpers, Command registration, and a `slot` + `mount(el, ctx) => dispose` contract. Dogfooding this contract while decomposing `app/board.js` makes built-in panels (`Inspector`, `Outline`, `Transport`, `HistorySlider`, `Presence`, `RadialMenu`) the first UI layers—and makes user-authored Library UI layers trivial to load under the existing Trust gate (ADR 0023).

### Estimated Size Impact on `app/`
`app/` is currently **13,661 lines** (8,454 JS/HTML + 5,207 CSS):
- **JS saved via `@ui-sdk/web` + dead-code cleanup:** ~**970 lines (~11% of JS)** across `colour-picker.js` (~260), `inspector.js` + `edge-resize.js` (~155), `font-picker.js` + `reference-search.js` (~115), `controls.js` (~100), `command-bar.js` + `connect-bar.js` (~85), `history-slider.js` (~65), `outline.js` (~55), `share-dialog.js` + `trust-prompt.js` (~55), and dead branches in `components.js`/`main.js` (~80).
- **CSS saved:** ~**400 lines (~9% of `style.css`)** from removing custom popup/spinner/range hacks (still styled via `tokens.css`).
- **Total `app/` reduction:** **~1,200–1,500 lines (~10–12%)**, bringing `app/` from **13.7k → ~12.2k lines**.
- **Why it’s still worth it:** The bulk of `app/` is domain engine UI (`style.css` 4.5k, `board.js` 1.9k, `text-editor/` 831, `renderers/` 607, `channel.js`/`history-actions.js`/`documents.js` 1.1k). `@ui-sdk/web` removes the gnarliest accessibility/focus/popup plumbing and makes **future custom UI layers 3–5× smaller**.

---

## 8. Recommended Strategy & Phased Roadmap

**Strategy:** Targeted clean-room simplification of the tangled seams (backed by the 172 existing tests), **not** a blank-slate rewrite.

| Phase | Effort | Scope |
| --- | --- | --- |
| **Phase 0: Pruning** | 1–2 days | Delete `documents/` (44 MB), empty dirs, `.DS_Store`, archive `.scratch/`; remove all headless & non-versioned Node-server branches (`app/components.js`, `app/main.js`, `/api/components`, `migrateLegacy`). |
| **Phase 1: Fast Perf Wins** | 3–5 days | Implement 2-stage `core/graph.js` + `core/evaluate.js` (compiled IR + early cut-off) + `core/handle-flow.js`; fix `union`, `intersections`, `accordion`/`ribbon`, `shader-gl` pixel cap; add `GET /api/bootstrap`. |
| **Phase 2: Server Simplification** | 1–2 weeks | Unify local & cloud on D1 (delete `DocumentIndex` DO); declarative router in `worker/index.js`; replace 4-layer Document stack with Automerge-native Document engine + separate Presence/Views; extract `worker/peer-sync.js`; cache Automerge change metadata. |
| **Phase 3: Modular UI & Components** | 1–2 weeks | Vendor curated `@ui-sdk/web` subset into `vendor/ui-sdk/`; introduce `app/ui-sdk.js` (`EditorContext` + `slot`/`mount`); decompose `app/board.js` & `app/style.css` into per-concern modules/stylesheets; standardize `components/` and move `wg-*` out of Core. |
