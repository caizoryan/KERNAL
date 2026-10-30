# Agent tools

Start the app with `npm start` and connect an MCP client to `http://localhost:4173/mcp` (Streamable HTTP). `PORT` changes the port; `DOCUMENTS_DIR` selects a different document folder.

Every result request names a Document. Results are derived by the same browser app that displays the Board; the server never evaluates or stores them as Document state.

| Tool | Arguments | Result |
| --- | --- | --- |
| `get_outputs` | `document`, `node`, optional `viewer` | Node outputs, resolved `inputs` and `wired` slots (or its evaluation error), clock time, viewer id, and `source` (`browser` or `headless`). A bitmap mark (a shader's output) appears as a descriptor, `{ type: "image", x, y, width, height, source: "bitmap", sourceWidth, sourceHeight }`; its pixels stay in the browser, visible through a Frame screenshot. |
| `screenshot` | `document`, optional `target` (`view` or `frame`), Frame `node`, optional `viewer` | PNG MCP image plus dimensions and viewer/source metadata. |
| `reload_components` | `document` | Reloaded component ids and load failures for each connected viewer. |

`list_documents` returns every Document name. `list_viewers` (optional `document`) returns connected viewers, most recently active first, each with `document`, `viewer`, `headless`, `lastActive`, `active` and `view` (pan, zoom, selection). `active` marks the real browser the user last interacted with, so its `document` is the current Document. Activity is the last view-state update, so it is a proxy for focus.

The existing read/edit tools are `get_document`, `get_log`, `get_view_state`, `list_components` (each component's `id`, `schema`, `inputs` and `outputs`, plus `failures`; Displays and Handles are browser code and are not listed), `apply_transaction`, and `undo`. Transactions can use primitive operations or named Board edits, including `resizeNode`, `renameNode` (`[id, newId]`: rewrites the node's key and every edge and cluster naming it, and each viewer's View state follows; refused when the name is empty, contains `.` or is taken) and `connect`. `connect` takes `{ id, from: { node, output }, to: { node, input }, reference? }`: with `reference: true` the edge is a Reference, which evaluates like any edge but is not drawn on the Board. A Reference may come from a Variable, `from: { variable: "name" }`; that form needs `reference: true` and `to.input`, and `connect` refuses it with an error otherwise.

## Browser selection

Requests prefer an open browser viewing the named Document. An optional viewer id selects a particular browser; if it has disconnected, the headless client restores its saved pan, zoom, per-node view settings, and viewport size. Without a viewer id, the fallback uses a saved non-headless viewer's view, or a 1600 × 1000 viewport if none exists. Each reply is correlated to its requesting socket, and requests wait until the browser has received the server's current Log position.

The server lazily starts one Playwright browser and a page per requested Document. Requests that restore different views in the same managed page run in order. A later real browser takes priority over the existing headless page. Browser pages and pending requests are closed when the server stops.

Install a browser with `npx playwright install chromium`, use an installed Google Chrome, or set `CHROME_PATH` to a browser executable. Launch happens only when a request needs the fallback.

## Captures and reload

A view capture rasterizes a clone of the current browser viewport, preserving computed styles, form values, scroll offsets, and live canvas pixels. Offscreen nodes are omitted. A Frame capture reads its displayed Canvas or SVG surface, independently of its node container size. Normal browser restrictions on exporting cross-origin image pixels apply.

Component reload updates the catalog, controls, and evaluation without navigating away or resetting the clock. Component modules and their relative helper imports load under a fresh module-generation URL. Use relative imports for helpers that need to reload together. Load failures remain visible on their affected nodes; the rest of the graph continues to work. Reloading does not append a transaction.

To add a component as an agent: write its module under `components/`, call `reload_components`, then use `apply_transaction` to add a node with that component id. `get_outputs` can immediately inspect it.

## Verification

`npm test` runs the evaluation and Document-service tests. `npm run test:browser` exercises the real MCP endpoint using an isolated server, temporary Document, and temporary component/helper modules. It checks live-browser preference, outputs/errors, Canvas and SVG pixels, viewport PNGs, hot reload, headless fallback, and concurrent captures for disconnected viewers. The script prints the directory containing its PNG artifacts and does not edit live Documents.
