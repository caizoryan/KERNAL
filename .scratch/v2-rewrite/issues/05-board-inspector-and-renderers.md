# 05: Board, Inspector, unified Renderers, and @ui-sdk/web shell

**What to build:** Build the browser runtime on `@ui-sdk/web`, Solid `h()`, `useDrag`, and a single `walkMarks` traversal driving thin Canvas 2D and SVG renderers. Deliver a complete interactive end-to-end editing loop: bootstrap via `GET /api/bootstrap`, optimistic Transactions over WebSocket, Board pan/zoom/marquee/node-drag/Container-drop/wire-drawing, Graph vs Tune mode switching with Spotlight and view filter toggles, static Radial Menu and `<ui-command>` bar, Inspector controls with `<ui-trigger-menu>` `=` expression editing (`@node.output` & `#node.field`) and `<ui-color-picker>`, and `<ui-resizable>` panels.

**Blocked by:** 02: Engine tracer bullet — operations, 2-kind edges, expressions, and compiled evaluator, 03: Automerge document engine, DocumentObject DO, and live WebSocket room, 04: Content-addressed component versions, VFS Library DO, and Trust

**Status:** ready-for-agent

- [ ] Page boot fetches session, trust, and core component offers in one `GET /api/bootstrap` call and connects to the Document WebSocket cleanly
- [ ] All dialogs, popovers, comboboxes, color pickers, panel resizers, collapsible groups, shortcuts, and toasts use `@ui-sdk/web` elements with one LIFO Escape stack
- [ ] Board interactions (pan, zoom, node drag, marquee select, Container drop/pull-out, wire drawing) share one `useDrag` pointer-capture primitive with live preview and single-transaction commit
- [ ] Inspector displays schema-derived Controls, edits `=` Expressions with `@` and `#` `<ui-trigger-menu>` autocomplete, and switches cleanly between Graph mode and Tune mode (Outline + Spotlight + view filter toggles)
- [ ] One shared `walkMarks` driver renders marks to both Canvas 2D and SVG accurately (tested via SVG output and canvas smoke checks)
