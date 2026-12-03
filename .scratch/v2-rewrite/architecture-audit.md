# Architectural Audit — v2 Rewrite Regressions & Systemic Risks

**Status:** Active audit (updated after pan-lag, Clock, `h()`/`el()`, Keyframes, CSS shell, and `UpdateOffers` fixes)
**Scope:** Cross-cutting reactivity, layout, rendering, state management, and runtime boundaries across `engine/`, `app/`, and `server/`, compared against v1 (`../local-publisher`) patterns.

---

## Executive Summary

The v2 rewrite simplified module boundaries significantly, but introduced a class of **reactive over-invalidation, missing boundary isolation, and lifecycle regressions**—mostly around Solid's fine-grained reactivity (`createMemo`, `h()` vs `el()`, `createEffect`) and CSS/layout contracts. Several **P0** user-facing regressions (pan lag, unpausable Clock, vanishing/stuck overlays, collapsed viewport, Inspector z-index, broken Keyframes diamond drags) have now been fixed; several **P1/P2** systemic issues remain open and should be addressed next to ensure smooth 60fps playback and maintainable growth.

---

## P0 — Critical Issues (All Fixed in Current Pass or Prior Session Fixes)

### 1. Missing Reactive Firewall Around `view` State & `viewWithDefaults` Object Churn *(Fixed)*
- **Where:** `engine/view-state.js` (`viewWithDefaults`), `app/document-store.js` (`view`), `app/board.js`, `app/outline.js`, `app/history-panel.js`, `app/editor.js`.
- **What went wrong:**
  - All per-viewer UI state (`pan`, `zoom`, `selection`, `filters`, `panels`, `outline`, `nodes`, `historyPosition`) lives inside one immutable `view` object.
  - v1 isolated this in `../local-publisher/app/board-model.js` using shallow-equality memos (`sameRecord`, `sameList`) for every sub-slice.
  - v2 omitted that boundary *and* called `viewWithDefaults(raw())` inside `document-store.js:27`, where `viewWithDefaults` allocated fresh `{ ...DEFAULT_FILTERS, ...view.filters }`, `panels`, and `outline` objects on every pan/zoom tick.
  - `board.js` also read `view().nodes` directly inside `collapsed()`, pulling the entire `layout()` → `shown()` → `edgeLines()` pipeline into `pan` updates, while `outline.js`, `history-panel.js`, and `editor.js` (`Chrome`) read raw `view()`.
  - `board.js` additionally called `board.getBoundingClientRect()` on every `pointermove` and emitted cursor updates during active panning.
- **Fix applied:** Preserved sub-object identities in `viewWithDefaults` when already complete; added equality-checked slice memos in `board.js`, `outline.js`, `history-panel.js`, and `editor.js` (`Chrome`); cached `.board` origin via `ResizeObserver` / `resize`; skipped cursor emission during pan; coalesced trackpad `wheel` scroll/pinch bursts via `createWheelBatcher` (`1× rAF`) and added `overscroll-behavior: none` + `will-change: transform`.

### 2. Solid `h()` One-Shot Thunk Disposal Bug at Component Roots *(Fixed — Needs Guardrail)*
- **Where:** `app/ui/el.js` vs `vendor/solid/h.js:13-19`, manifested in `app/update-offers.js`, risked in `app/presence.js`, `app/connect-bar.js`, `app/radial-menu.js`.
- **What went wrong:** Solid hyperscript `h()` returns a lazy thunk that builds DOM once inside the caller's `insert` scope. Putting a bare `h(Show, ...)` inside another `Show` or conditional re-render disposes the inner computation while the stale thunk continues returning the old orphaned DOM element (which kept `.update-offers` stuck on screen after **Update** or **Not now**).
- **Fix applied:** Converted `UpdateOffers`, `Presence`, `ConnectBar`, and `RadialMenu` roots/branches to `el(...)`.
- **Remaining risk:** Nothing prevents future contributors from returning `h(...)` at a component root (`app/inspector.js` still returns `h(...)` inside helper thunks). Adding a simple test/lint check or replacing `h` usage at component returns with `el` eliminates this permanently.

### 3. Clock Auto-Play & Reactive Signal Loop Making Pause Impossible *(Fixed)*
- **Where:** `app/main.js:58-60`, `app/clock.js:57-64`.
- **What went wrong:** `createEffect(() => (timed() ? clock.play() : clock.pause()))` both auto-started playback whenever a `time = true` node (such as `core/keyframes`) existed and called `clock.play()`, which read `playing()` inside the effect. Clicking Pause / Step / timeline scrub set `playing(false)`, immediately re-running the effect and restarting `clock.play()`.
- **Fix applied:** Removed auto-play so Clock stays paused until user action (only auto-pausing when `!timed()` or unmount), and wrapped `playing` check inside `untrack(playing)` in `app/clock.js`.

### 4. CSS Shell Definite Height Collapse & Panel Stacking Inversion *(Fixed)*
- **Where:** `app/styles/app.css:3-4`, `app/styles/editor.css:4-8`, `app/styles/pages.css:4`.
- **What went wrong:** Changing `html, body` to `min-height: 100%` broke percentage height resolution (`#root { height: 100% }` → `auto` → `.editor` 0px because all children are `position: absolute`), collapsing `.board` to `0px` and hiding every node. Earlier, omitting `z-index` on `.editor > .board` allowed `.board-world` (`z-index: 1`) to paint above `.panels` (`z-index: auto`).
- **Fix applied:** Restored definite `height: 100%`, added `100dvh` floor on `.editor`, established explicit stacking layers (`board: 0`, `panels: 2`, floating chrome: `3`, update-offers: `4`, live-cursor: `5`, activity/history: `8`, radial: `9`).

### 5. Pointer Capture on Ephemeral Child DOM Elements (`NodeDisplay`) *(Fixed)*
- **Where:** `app/node-display.js:48-57`.
- **What went wrong:** `NodeDisplay.drag(event, options)` captured pointer on `event.currentTarget`. During live `preview()` drags (e.g., `core/keyframes` diamonds), reactive re-rendering detached the diamond element, firing `lostpointercapture` and aborting every drag on the first pixel of movement.
- **Fix applied:** Captured pointer on the persistent `.node-display` `root` container.

---

## P1 — High-Priority Open Architectural Issues

### 6. 60fps Board Layout + SVG Wire + Inspector Recomputation During Clock Playback *(Open)*
- **Where:** `app/board.js:53`, `app/board/layout.js:44-65`, `app/inspector.js:58-60`.
- **Issue:** During Clock playback, `evaluation()` produces a new object every animation frame (every time `clock.time()` ticks).
  - `app/board.js:53` defines:
    ```js
    const open = createMemo(() => boardLayout(document(), components(), evaluation()?.results));
    ```
    Notice `open` has **no custom equality check**, and it reads `evaluation()?.results` (new object identity on every frame).
  - Consequently, at **60fps while Clock plays**, Solid recomputes:
    1. `boardLayout(...)` for **every node on the Board**
    2. `collapsedLayout(...)` + `containerBox(...)`
    3. `edgeLines(...)` (including `isStub`, `isMarksEdge`, `offersHandles`)
    4. All style bindings on `.node`, `.container-box`, and `WireLayer`.
  - Similarly, `app/inspector.js:58,60` recomputes `inspect(...)` and `connections(...)` across all selected nodes on every frame while playing, even though schemas, labels, and connections have not changed (only values changed!).
- **Recommended fix:**
  - Compare `open` (`boardLayout`) by geometry/ports equality (`x`, `y`, `width`, `height`, `inputs`, `outputs`, `displayHeight`, `picture.width`, `picture.height`)—or memoize per-node boxes—so value-only `evaluation` ticks during playback do **zero** Board/Wire/Container layout work unless a dynamic port count or Frame dimension actually changed.
  - Separate static Inspector schema/wire metadata from live evaluated values in `app/inspector.js`.

### 7. Monolithic Root State Object in `channel.js` / `document-store.js` *(Fixed)*
- **Where:** `app/channel.js:33-35`, `app/document-store.js:22-54`.
- **Issue:** Every WebSocket message (`cursor`, `presence`, `camera`, `view`, `transaction`, `document`) mutates a single `state` object and triggers `onChange(snapshot)`. Reading one monolithic `state()` signal in `document-store.js` woke every selector (`document`, `position`, `view`, `canEditLive`, `people`, `cursors`, `camera`, `connected`, `refused`) on every `pan` / `wheel` tick and remote cursor update.
- **Fix applied:** Split `openDocument()` in `app/document-store.js` into independent Solid signals per field updated via `batch()` only when each field reference actually changes (`!==`), so `channel.setView()` only wakes `rawView()` subscribers and remote `cursor` updates only wake `cursors()` subscribers.

### 8. Unthrottled Synchronous `FrameDisplay` Redraws & Async Image Race *(Open)*
- **Where:** `app/frame.js:29-42`, `app/renderers/canvas.js`.
- **Issue:**
  - In v1, `FrameDisplay` coalesced canvas/SVG redraws through `clock.next(...)` (at most once per animation frame). In v2, `FrameDisplay`'s `createRenderEffect` calls `renderMarks(...)` or sets `svg.innerHTML = renderSVG(...)` **synchronously and immediately** whenever `picture()` changes—so rapid previews/drags or multi-signal bursts can paint multiple times within one frame.
  - When `renderMarks` triggers an async image load (`redraw` callback at `app/frame.js:41`), there is no generation/stale check if `picture()` changes again before the image finishes loading; an older `redraw()` can paint stale marks over a newer frame.
- **Recommended fix:** Add a single `rAF` coalescer + `renderGeneration` token inside `FrameDisplay` so only the latest `picture()` paints once per frame and stale image `redraw` callbacks become no-ops.

### 9. Remaining `getTotalLength()` / `getPointAtLength()` Layout Reads in `WireLayer` *(Partially Fixed -> Complete Analytically)*
- **Where:** `app/board/wires.js:73-78`, `app/board/routes.js`.
- **Status:** In this pass, we added per-edge `createMemo(..., { equals: sameLine })` and reduced `getTotalLength()` from 4 calls to 1 per changed edge.
- **Remaining issue:** During a **node drag** (dragging a node with 10+ connected wires, or dragging a Container), Solid still interleaves `path.setAttribute("d", ...)` (DOM write) followed immediately by `path.getTotalLength()` / `path.getPointAtLength()` (SVG geometry read) inside each edge's `createRenderEffect`, forcing SVG path measurement N times per frame.
- **Recommended fix:** Compute midpoint/0.67/0.85 coordinates mathematically in `app/board/routes.js` (cubic Bézier / polyline interpolation is trivial pure JS math with zero DOM reads) instead of querying `getTotalLength()` / `getPointAtLength()`.

---

## P2 — Medium-Priority Open Issues

### 10. Non-Exception-Safe Global Drag Lock in `useDrag` *(Open)*
- **Where:** `app/ui/use-drag.js:6-16`.
- **Issue:** Module-level `let active = false;` prevents concurrent multi-pointer drags cleanly, **except** if any caller's `onStart`, `onMove`, or `onEnd` callback throws an uncaught error before `stop()` sets `active = false`. Once stuck `true`, every drag gesture across the entire Board (pan, marquee, node drag, resize, handles) stops working until page reload.
- **Recommended fix:** Wrap callback invocations in `try/finally` so `stop()` always runs and resets `active = false` on exception.

### 11. Global Singleton `clock` Shared Across Document / View Lifecycles *(Open)*
- **Where:** `app/clock.js:79`.
- **Issue:** Exporting one module-level `clock` singleton leaks `time`, `stepMode`, and `fps` state across client navigations/tests and couples `NodeDisplay`/`Frame` helpers to global state rather than per-Document/per-Editor context.

### 12. Content-Addressed Core Pinning Without Automatic Upgrade / Batch Bootstrap *(Open)*
- **Where:** `server/index.js:72-76`, `app/main.js`, `app/update-offers.js`.
- **Issue:**
  - `UpdateOffers` now gives users a one-click UI to upgrade pinned Core components in existing Documents. However, during local development (`ensureCore` re-publishing on every Core edit), every existing Document still requires manual **Update** clicks because documents pin exact SHA-256 hashes.
  - Additionally, `/api/bootstrap` (`server/index.js:75`) runs `await versions.get(version)` sequentially inside a `for...of` loop over all 94 Core components (`94` sequential R2 reads on a cold isolate) instead of `Promise.all` or storing a compact core index.

### 13. Import Map & Node Test Loader Drift *(Open)*
- **Where:** `index.html:14-26`, `scripts/core-imports.js:5-13`, `test/app/commands-and-controls.test.js:6-11`.
- **Issue:** Browser resolves `@ui-sdk/web` and `@ui-sdk/web/` via `index.html`, whereas `scripts/core-imports.js` omits `@ui-sdk/web/` and requires dynamic `await import(...)` ordering in Node tests because static ESM `import` declarations hoist before `registerHooks`. Adding `@ui-sdk/web` / `@ui-sdk/web/` to `scripts/core-imports.js` or running tests with `--import ./scripts/core-imports.js` fixes this at the root.
