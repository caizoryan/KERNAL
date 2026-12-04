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

## P1 — High-Priority Systemic Issues

### 6. 60fps Board Layout & Inspector Connection Churn During Clock Playback *(Fixed)*
- **Where:** `app/board.js:64`, `app/board/layout.js:68-89`, `app/inspector.js:60`.
- **Issue:** During Clock playback, `evaluation()` produces a new object every animation frame, which caused `boardLayout(...)` and Inspector `connections(...)` to invalidate downstream layout, wire routes, and wire chip DOM on every frame even when geometry/ports/connections hadn't changed.
- **Fix applied:** Added `sameLayout` equality check to `open = createMemo(...)` in `app/board.js` and `sameConnections` equality check to `connectionLists` in `app/inspector.js`, preventing value-only playback ticks from re-running Board/Wire layout or rebuilding Inspector connection chips.

### 7. Monolithic Root State Object in `channel.js` / `document-store.js` *(Fixed)*
- **Where:** `app/channel.js:33-35`, `app/document-store.js:22-54`.
- **Issue:** Every WebSocket message (`cursor`, `presence`, `camera`, `view`, `transaction`, `document`) mutates a single `state` object and triggers `onChange(snapshot)`. Reading one monolithic `state()` signal in `document-store.js` woke every selector (`document`, `position`, `view`, `canEditLive`, `people`, `cursors`, `camera`, `connected`, `refused`) on every `pan` / `wheel` tick and remote cursor update.
- **Fix applied:** Split `openDocument()` in `app/document-store.js` into independent Solid signals per field updated via `batch()` only when each field reference actually changes (`!==`), so `channel.setView()` only wakes `rawView()` subscribers and remote `cursor` updates only wake `cursors()` subscribers.

### 8. Unthrottled Synchronous `FrameDisplay` Redraws & Async Image Race *(Fixed)*
- **Where:** `app/frame.js:23-61`.
- **Issue:** Rapid previews/drags painted synchronously on every signal update and had no generation token guarding async image `redraw` callbacks.
- **Fix applied:** Coalesced `FrameDisplay` redraws through a single `requestAnimationFrame` slot and added a monotonic `gen` token (incremented on effect rerun and `onCleanup`) so stale image loads cannot paint over newer frames.

### 9. Synchronous `getTotalLength()` / `getPointAtLength()` Layout Reads in `WireLayer` *(Fixed)*
- **Where:** `app/board/wires.js:55-97`, `app/board/routes.js:80-128`.
- **Issue:** Every wire update interleaved SVG `d` writes with `getTotalLength()` and `getPointAtLength()` DOM geometry reads.
- **Fix applied:** Added analytical `edgeGeometry(from, to, shape, id)` (with cubic Bézier and polyline arc-length sampling) in `app/board/routes.js` so `WireLayer` places `.edge-mute` and `.edge-handles` purely in JS with zero DOM layout reads, paired with per-edge `sameLine` memoization.

---

## P2 — Medium-Priority Systemic Issues & Cleanup

### 10. Non-Exception-Safe Global Drag Lock in `useDrag` *(Fixed)*
- **Where:** `app/ui/use-drag.js:22-41`.
- **Issue:** If `onStart` or `onMove` threw an uncaught exception, module-level `let active = false` stayed `true`, disabling all Board drags until reload.
- **Fix applied:** Wrapped `onStart` / `onMove` inside `try / catch` calling `stop()` before rethrowing.

### 11. Global Singleton `clock` Shared Across Document / View Lifecycles *(Open — Deferred)*
- **Where:** `app/clock.js:79`.
- **Issue:** Exporting one module-level `clock` singleton couples components/Frame helpers to module state across client navigations/tests rather than a per-Editor instance.

### 12. Content-Addressed Core Pinning & Cold Bootstrap R2 Reads *(Mostly Fixed)*
- **Where:** `server/index.js:73-77`, `app/update-offers.js`.
- **Fix applied:** Added `UpdateOffers` UI for explicit upgrades on existing Documents, and parallelized `Promise.all` reads across `versions.coreHeads()` in `/api/bootstrap` (`server/index.js`). Remaining dev ergonomic enhancement: optional auto-upgrade toggle for local mode.

### 13. Import Map & Node Test Loader Drift + Legacy `components/*` Leftovers *(Fixed)*
- **Where:** `scripts/core-imports.js`, `components/`.
- **Fix applied:** Synced `@ui-sdk/web` / `@ui-sdk/web/` mappings into `scripts/core-imports.js`, removed duplicate loader hooks from `test/app/commands-and-controls.test.js`, and removed all 156 legacy v1 files outside `components/core/`.
