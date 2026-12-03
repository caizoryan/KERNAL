# Local Publisher v1 → v2 Comprehensive Feature Parity Audit

Compared `../local-publisher` (v1) against `local-publisher-rewrite` (v2) across all 14 functional areas from `docs/features.md` and `.scratch/v2-rewrite/spec.md`.

Each item is classified as:
- **Full Parity**: Implemented in v2 with equivalent behavior.
- **Fixed**: Parity gap identified in this audit and implemented cleanly in v2.
- **Intentional v2 Redesign / Out of Scope**: Deliberately dropped or simplified per `.scratch/v2-rewrite/spec.md` and `docs/v2-plan.md`.
- **Minor Remaining Gap**: Documented clearly (e.g., requires unbuilt backend route or deliberately left lightweight).

---

## 1. Graph & Evaluation

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Nodes, positions, sizes, data, rename | Full Parity | `engine/edits.js` (`renameNode`), `app/board.js` (`NodeName`) |
| Wires & fractional `edge.order` | Full Parity | `engine/edge-order.js`, `engine/evaluate.js` |
| Muted edges & Handle-mute toggle | Full Parity | `app/board/wires.js` (`.edge-mute`, `.edge-handles`), `engine/handles.js` |
| Pass through (`⌘`-click title) | Full Parity | `engine/board-edits.js` (`passThroughNodes`), `app/board.js` |
| Expressions (`=`), `@node.output`, `#node.field`, bare pass-through | Full Parity | `engine/expression.js`, `engine/evaluate.js` |
| Broken Expression fallback & auto-reconnect | Full Parity | `engine/evaluate.js`, `engine/edits.js` |
| Containers (nesting, Stubs, drop/pull-out) | Full Parity | `engine/containers.js`, `app/board/gestures.js` |
| Functions (`create-function`, `apply-function`, `return`) & Handle crossing | Full Parity | `engine/graph.js`, `engine/evaluate.js`, `components/core/apply-function/` |
| Early cut-off & resource lifecycle | Full Parity | `engine/evaluate.js`, `engine/graph.js` |
| Variables (`create-variable`, `read-variable`) | Intentional v2 Redesign | Replaced by `=@node.output` Expressions (`spec.md`) |
| Ties (`⌥`-drag across wires, tie bars) | Intentional v2 Redesign | Dropped in favor of Containers + Expressions (`spec.md`) |
| Standalone `@`/`#` non-expression edge types | Intentional v2 Redesign | Unified into `{ expression }` (`spec.md`) |

## 2. Board & Gestures

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Pan, wheel/pinch zoom, zoom shortcuts (`⌘=`, `⌘-`, `0`) | Full Parity | `app/board.js`, `app/editor.js`, `engine/view-state.js` |
| Multi-node drag, Container drop/pull-out | Full Parity | `app/board.js`, `app/board/gestures.js` |
| Marquee selection (`⇧`-drag) of nodes and edges | Full Parity | `app/board.js` (`sweptEdges` + `marqueeHits`) |
| Wire drawing & node-body smart aim | Full Parity | `app/board.js`, `app/board/connect-target.js` |
| 4 Edge shapes (curve, orthogonal, lanes, angled) | Full Parity | `app/board/routes.js`, `app/edge-shape.js` |
| Copy/paste across tabs, `⌥` duplicate, `⌘G`/`⇧⌘G`, `⌘I` swap, `⌘M` merge, `⌥⌘C` connect matching, fold, node resize | Full Parity | `app/editor.js`, `engine/edits.js`, `engine/board-edits.js` |
| Edge-selected splice (`addNodeOnEdges`) & lone-Frame `⏎` add | Full Parity | `app/editor.js`, `engine/board-edits.js` |
| Connect Bar (`⇧C` for two selected nodes) | **Fixed** | `app/connect-bar.js`, `app/editor.js`, `app/commands.js`, `app/styles/editor.css` |
| `⇧` Replace selected nodes & `⇧` per-wire splice (`each: true`) | **Fixed** | `engine/board-edits.js` (`replaceNodes`), `app/editor.js` (`addNode`, `CommandBar`) |
| Opening View auto-pan when nodes are off-screen | **Fixed** | `app/board/opening-view.js`, `app/board.js` (`openingPan`, `revealNode`) |
| `Esc` leaving Tune mode (keeping selection) & `⌘⌥⇧⏎` reset focus | **Fixed** | `app/frame-keys.js` |
| Port `=` reference marker click-to-reveal source | **Fixed** | `app/board.js` (`.port-ref`, `revealNode`) |
| Pinned nodes layer & 8-step View Mode ladder | Intentional v2 Redesign | Dropped per `spec.md` in favor of 2 modes + filter toggles |

## 3. Radial Menu

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Static derivation from Commands (no DB sync/editor) | Intentional v2 Redesign | Static default layout per `spec.md` |
| Default v1 8-wedge compass layout (`Selection`, `Marks`, `frame`, `Effects`, `More`, `Values`, `Structure`, `Modes`) + nested rings | **Fixed** | `app/commands.js` (`DEFAULT_ARRANGEMENT`, `ringAt`, `resolveCommand`), `app/icons.js` |
| Marking-menu hold-drag-across-edge (`RING_RADIUS = 110`, `DEAD_ZONE = 28`), `Q` key hold, click-mode fallback | **Fixed** | `app/radial-geometry.js`, `app/radial-menu.js`, `app/editor.js`, `app/styles/editor.css` |
| Right-click unselected node/edge selects it before opening + `Shift` variant + adds at pointer | **Fixed** | `app/board.js` (`onRadial`), `app/editor.js` (`openRadialByDrag`, `addNode`) |

## 4. Outline Panel & Tune Mode

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Upstream `feeding()` graph traversal (Wires, Expressions, Functions) for Spotlight Frame | **Fixed** | `app/outline-items.js` (`feeding`, `outline`) |
| Component `NodeDisplay` UI rendered inline under each Outline row | **Fixed** | `app/outline.js` (`NodeDisplay` mounted via `untrack` in `.outline-display`), `app/styles/editor.css` |
| `component` / `steps` grouping & `fields` / `name` / `steps` sorting + persisted `view.outline` + group fold/select-all | **Fixed** | `engine/view-state.js` (`outlineView`), `app/outline.js` |
| Clicking a Frame in Tune mode spotlights it + opens Outline | **Fixed** | `app/board.js`, `engine/view-state.js` (`modeView`) |

## 5. Spotlight Backdrop & Lock/Unlock

| Feature | Status | Notes / File References |
| --- | --- | --- |
| `spotlight` View state & board dimming (`spotlightSet`) | Full Parity | `engine/view-state.js`, `app/board/filters.js` |
| Pinned Spotlight Frame picture behind Board scaled to viewport + Lock/Unlock toggle (`view.spotlightLocked`) + unlocked interactive Handles + `⇧F` | **Fixed** | `app/board/layout.js` (`spotlightScale`), `app/frame.js`, `app/frame-handles.js`, `app/board.js`, `app/editor.js`, `app/icons.js`, `app/styles/editor.css` |

## 6. Inspector

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Number scrub (`⇧ ×10`, `⌥ ×0.1`), steppers, colour picker, font picker, `=` expression editor with `@`/`#` trigger menu | Full Parity | `app/inspector.js`, `app/inspector/controls-view.js`, `app/inspector/expression-editor.js` |
| Multi-node editing (matching `(name, kind)`, grouping equal values, multi-node Transaction) | **Fixed** | `app/inspector/model.js` (`inspect`, `groups`), `app/inspector.js` |
| Case-insensitive `group` normalization (`"transform"` vs `"Transform"` 2-col X/Y/W/H grid) | **Fixed** | `app/inspector/model.js`, `app/styles/editor.css` |
| Per-wire chips on collecting inputs, drag-to-reorder wires, click chip to reveal source | **Fixed** | `app/inspector/model.js` (`connections`), `app/inspector.js`, `app/editor.js` (`onReveal`) |
| `Typography` group layout & `array`/`object` JSON field fallback control | **Fixed** | `app/inspector.js`, `app/inspector/controls.js`, `app/inspector/controls-view.js` (`JsonControl`) |

## 7. Frames, Handles, Point / SVG / Text Editing & Keyframes

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Visual Handles (`boxHandle`, `circleHandle`, `group`, `repeat`, `kaleidoscope`, `columns`/`rows`, `apply-function`) | Full Parity | `app/frame-handles.js`, `app/frame-placements.js`, `sdk/handles.js` |
| Value Handles (`editOutput` on `number`, `slider`, `slider2D`, `map`, `keyframes`, `dimension`, `string`, `markdown`) | Full Parity | `engine/handles.js`, `app/handle-edit.js` |
| Group move, enter group (`dblclick`), `Esc` step out, `⌥` duplicate Handle | Full Parity | `app/frame-handles.js`, `app/frame-keys.js` |
| Point editing & Pen tool (`path`, `polygon`), SVG element editing | Full Parity | `sdk/point-editor.js`, `sdk/svg.js`, `components/core/svg/` |
| Rich text ProseMirror in-frame editing, IME, Runs styling | Full Parity | `sdk/text-editor/`, `sdk/runs.js`, `components/core/text/` |
| Keyframes graphical timeline Display (ruler scrub, track lanes, SVG curve, easing + custom `linear()`, diamond drag, track rename/remove with wire ops, playhead) | **Fixed** | `components/core/keyframes/timeline.js`, `components/core/keyframes/keyframes.js`, `app/node-display.js` (`outgoing`, atomic `extra` ops), `app/styles/editor.css` |
| Slider arrow-key nudge | **Fixed** | `app/frame-keys.js` |
| Frame `index` spread/packet selector | Minor Remaining Gap | v2 `components/core/frame/frame.js` flattens collected marks without `index` spread picker |

## 8. Clock & Animation

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Single `requestAnimationFrame` Clock (`play`, `pause`, `seek`, `step`), ClockBar | Full Parity | `app/clock.js`, `app/clock-bar.js` |
| `seconds` / `frames` step mode & FPS selector (default 24, no frame skipping) | **Fixed** | `app/clock.js` (`STEPS`, `snap`, `advance`), `app/clock-bar.js` |

## 9. Collaboration: Presence, Cursors, Follow

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Worker WS protocol (`presence`, `cursor`, `follow`, `camera`) & `app/channel.js` | Full Parity | `server/document-object.js`, `app/channel.js` |
| Collaborator Presence pills top-centre + click to Follow + remote selection rings + live Cursor arrows | **Fixed** | `app/presence.js`, `app/document-store.js`, `app/board.js`, `app/editor.js`, `app/main.js`, `app/styles/editor.css` |

## 10. History, Activity, Branches, Named Versions & Merge

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Automerge history slider, read-only past state at pinned component versions, whole-doc & single-node Restore, Branches, Merge/Update preview dialogs, Named versions | Full Parity | `server/document-engine.js`, `server/history-routes.js`, `app/history-panel.js` |
| Author labels (agent vs tab), collapsed edit chunks, `←`/`→`/`PageUp`/`PageDown` keyboard stepping, connection status dot | **Fixed** | `app/history-panel.js` (`authorLabel`, `chunksOf`, keyboard listener, status dot) |
| Delete named version from History UI | Minor Remaining Gap | `server/history-routes.js` exposes `POST /history/bookmark` only (no DELETE route) |

## 11. Components & Library

| Feature | Status | Notes / File References |
| --- | --- | --- |
| 94 Core components in `components/core/<name>/` + content-addressed `core-bundle.json` + Library VFS DO + Trust prompts | Full Parity | `components/core/`, `server/versions.js`, `server/library-object.js`, `app/trust-prompt.js` |
| Missing non-dropped Core components: `item`, `horizontal-line`, `vertical-line`, `fold-typer` | **Fixed** | `components/core/{item,horizontal-line,vertical-line,fold-typer}/`, `sdk/fold-geometry.js`, `server/core-bundle.json` (94 components) |
| Component Update Offers banner | Minor Remaining Gap | Server has `/api/documents/:id/components/:owner/:name/versions` descendants API; automatic UI offer banner deferred |
| `create-variable`, `read-variable`, `wg-chain`, `wg-person`, `zz-fixture` | Intentional v2 Redesign | Explicitly out of scope (`spec.md`) |

## 12. Renderers (Canvas 2D & SVG)

| Feature | Status | Notes / File References |
| --- | --- | --- |
| Unified `walkMarks` traversal, gradients, clip, opacity, baseline `text-layout`, SVG/PNG/JPEG/MP4 export | Full Parity | `app/renderers/walk-marks.js`, `app/renderers/canvas.js`, `app/renderers/svg.js` |
| `exportRaster` awaiting uncached external `image.src` loads before `toBlob` | **Fixed** | `app/renderers/canvas.js` (`exportRaster`, `imageSources`) |

## 13. Pages, Sharing & Chrome

| Feature | Status | Notes / File References |
| --- | --- | --- |
| `/documents`, `/account`, `/settings`, `/sign-in`, `/docs`, Share dialog, Roles, Hand-over, Trash, 9 Themes | Full Parity | `app/pages.js`, `app/sharing.js`, `app/theme.js` |
| Documents page search, sort (`updated`/`created`/`name`), pastel mosaic fallback thumbnails, Share action | **Fixed** | `app/pages.js`, `app/sharing.js` (`ShareDialog`), `app/styles/pages.css` |
| `/new` quick-create redirect route | **Fixed** | `server/index.js` |
| Top Link Banner for read-only / sign-in-to-edit state | **Fixed** | `app/editor.js` (`.link-banner`), `app/styles/editor.css` |

## 14. Server, Sync & MCP

| Feature | Status | Notes / File References |
| --- | --- | --- |
| 2-DO + Unified D1 architecture, live on-open cloud sync, manual `POST /api/sync`, Library 3-way conflict copies, direct MCP server | Full Parity | `server/index.js`, `server/mcp.js`, `server/sync.js`, `server/library-sync.js` |
| `AccountSync` background polling DO & headless Playwright fallback | Intentional v2 Redesign | Retired per `spec.md` |
