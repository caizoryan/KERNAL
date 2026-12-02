# 05: Board, Inspector, unified Renderers, and @ui-sdk/web shell

**What to build:** Build the browser runtime on `@ui-sdk/web`, Solid `h()`, `useDrag`, and a single `walkMarks` traversal driving thin Canvas 2D and SVG renderers. Deliver a complete interactive end-to-end editing loop: bootstrap via `GET /api/bootstrap`, optimistic Transactions over WebSocket, Board pan/zoom/marquee/node-drag/Container-drop/wire-drawing, Graph vs Tune mode switching with Spotlight and view filter toggles, static Radial Menu and `<ui-command>` bar, Inspector controls with `<ui-trigger-menu>` `=` expression editing (`@node.output` & `#node.field`) and `<ui-color-picker>`, and `<ui-resizable>` panels.

**Blocked by:** 02: Engine tracer bullet — operations, 2-kind edges, expressions, and compiled evaluator, 03: Automerge document engine, DocumentObject DO, and live WebSocket room, 04: Content-addressed component versions, VFS Library DO, and Trust

**Status:** ready-for-agent

- [ ] Page boot fetches session, trust, and core component offers in one `GET /api/bootstrap` call and connects to the Document WebSocket cleanly
- [ ] All dialogs, popovers, comboboxes, color pickers, panel resizers, collapsible groups, shortcuts, and toasts use `@ui-sdk/web` elements with one LIFO Escape stack
- [ ] Board interactions (pan, zoom, node drag, marquee select, Container drop/pull-out, wire drawing) share one `useDrag` pointer-capture primitive with live preview and single-transaction commit
- [ ] Inspector displays schema-derived Controls, edits `=` Expressions with `@` and `#` `<ui-trigger-menu>` autocomplete, and switches cleanly between Graph mode and Tune mode (Outline + Spotlight + view filter toggles)
- [ ] One shared `walkMarks` driver renders marks to both Canvas 2D and SVG accurately (tested via SVG output and canvas smoke checks)

## Comments

05a done (shell, channel, evaluation, renderers; no boxes ticked, 05b finishes the ticket). Verified in the Browser pane against `wrangler dev`: rect→frame Document renders, live updates from another client and own optimistic Transactions both redraw, no console errors. Public APIs for 05b:

- `app/ui/api.js`: `api(path, { method?, body? })` (JSON; throws `Error` with server message and `.status`), `bootstrap(documentId?)` -> `GET /api/bootstrap[?document=id]` = `{ account, mode, trusted, core: { "core/x": { version, manifest } }, documents | document: { id, name, role } | null }`.
- `app/channel.js` `createChannel({ url, onChange, ... })` (pure, tested with a fake socket): `state()`, `transact(name, ops, { rename })`, `preview(ops|null)`, `undo()`, `setView(view)` (shown now, sent after 200 ms), `cursor(at|null)`, `follow(account)`, `onRequest(handler)`, `onError(fn)`, `close()`. `app/optimistic.js` is the pending/rebase model.
- `app/document-store.js` `openDocument(id)` -> Solid accessors `document()`, `view()` (always complete), `updateView(view => view)`, `canEdit`, `connected`, `refused`, `people`, `cursors`, plus `transact`, `preview`, `undo`, `channel`.
- `app/components.js` loader (`moduleUrl(version, name)` = `/versions/<id>/<name>.js`, trust gate via `app/trust-prompt.js` `<ui-alert-dialog>` and `POST /api/trust`); `app/evaluation.js` `createEvaluation({ document, components, clock })` -> accessor of `{ compiled, outputs, handles, results, ... }` (reuses the compiled graph, `prev` early cut-off, reads `clock.time()` only when a timed node exists); `app/clock.js` shared rAF Clock (`play/pause/seek/time`). Engine `evaluateGraph` now catches a throwing transform: `results[id].error`, outputs `{}`.
- `app/renderers/walk-marks.js` `walkMarks(marks, { enter(layer), exit(layer), leaf(mark) })` with `groupMatrix`, `styleOf`, `pointsOf`; backends `svg.js` `renderSVG(marks, { width, height })`, `canvas.js` `drawMarks(ctx, marks)` / `renderMarks(canvas, marks, opts)` / `exportRaster`; `plain-text.js` is the pluggable text layout (ticket 10 replaces). Gradients, images-as-bitmaps and CMYK arrays were not ported.
- Board seams (`app/board.js`, CSS `app/styles/app.css`, tokens `app/styles/tokens.css`): `.board` (surface, take pointer events here), `.board-world` (pan/zoom transform), `.node[data-node-id]` with `.node-title`, `.node-body` (Frame picture via `app/frame.js` `FrameDisplay`, `framePicture`, `FRAME = "core/frame"`); `Board({ store, evaluation, world, chrome })` takes extra world and chrome children. `app/viewer-rpc.js` answers getOutputs, exportFrame (svg/png/jpeg), screenshot.
- Gotcha learned: in a Solid `For`/`Show` callback, finish the `h(...)` with a trailing `()`; a lazy `h()` element is built by the parent's insert and its effects are disposed on re-render, freezing the box.
- Added `GET /api/bootstrap`, `/d/:id` serving the shell, `@ui-sdk/web/` in the import map, minimal `components/core/{rect,frame,number}` (no imports; `server/core-bundle.json` rebuilt). Not done for 05b: toast uses `toast({ title, type: "error" })` unverified visually; dialog placement is unstyled.
