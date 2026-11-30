# Agent tools

Start the app with `npm start` (the Worker, under `wrangler dev`) and connect an MCP client to `http://localhost:4173/mcp` (Streamable HTTP; `.mcp.json` does this). In the cloud the same endpoint is `/mcp` on the deployed origin, called with an Account's API key. The tools are defined in `agent/` and served by `worker/mcp.js`.

Every Document is named by its id. Every result request names a Document. Results are derived by the same browser app that displays the Board; the server never evaluates or stores them as Document state.

| Tool | Arguments | Result |
| --- | --- | --- |
| `get_outputs` | `document`, `node`, optional `viewer` | Node outputs, resolved `inputs` and `wired` slots (or its evaluation error), clock time, viewer id, and `source` (`browser`). A bitmap mark (a shader's output) appears as a descriptor, `{ type: "image", x, y, width, height, source: "bitmap", sourceWidth, sourceHeight }`; its pixels stay in the browser, visible through a Frame screenshot. |
| `screenshot` | `document`, optional `target` (`view` or `frame`), Frame `node`, optional `viewer` | PNG MCP image plus dimensions and viewer/source metadata. |
| `export_frame` | `document`, Frame `node`, optional `format` (`svg` default, `png`, `jpeg`), optional `dpi` (PNG/JPEG; default the Frame's), optional `viewer` | The file the Frame's export buttons make, drawn from its evaluated marks rather than screen pixels. SVG comes back as text; PNG and JPEG as an MCP image. Then metadata: `format`, `width`/`height` in points, `dpi` and `pixelWidth`/`pixelHeight` for rasters, clock `time`, viewer and source. Bitmap marks are embedded in an SVG as PNG data, so an SVG is only as vector as the marks feeding it. |
| `reload_components` | `document` | Reloaded component ids and load failures for each connected viewer. |

`create_document` makes a Document and returns its id. `list_documents` returns every Document's id, name, created and updated dates. `list_viewers` (optional `document`) returns connected viewers, most recently active first, each with `document`, `viewer`, `lastActive`, `active` and `view` (pan, zoom, selection). `active` marks the real browser the user last interacted with, so its `document` is the current Document. Activity is the last view-state update, so it is a proxy for focus.

The existing read/edit tools are `get_document`, `get_log`, `get_view_state`, `list_components` (each component's `id`, `schema`, `inputs` and `outputs`, plus `failures`; Displays and Handles are browser code and are not listed), `apply_transaction`, and `undo`. Transactions can use primitive operations or named Board edits, including `resizeNode`, `addToContainer` (`[ids, container]`: makes nodes members of a Container node, wiring a compatible output into its drop input as a Stub edge, or member-only when none fits; refused for loops and non-Containers), `removeFromContainer` (`[ids]`: removes membership and its Stub edge only), `moveNodes` (`[ids, dx, dy]`; a moved Container carries its members), `renameNode` (`[id, newId]`: rewrites the node's key and every edge naming it, and the `container` of members of it, and each viewer's View state follows; refused when the name is empty, contains `.` or is taken) and `connect`. `connect` takes `{ id, from: { node, output }, to: { node, input }, reference? }`: with `reference: true` the edge is a Reference, which evaluates like any edge but is not drawn on the Board. A Reference may come from a Variable, `from: { variable: "name" }`; that form needs `reference: true` and `to.input`, and `connect` refuses it with an error otherwise.

`get_document` takes `document` and an optional nonnegative integer `position`. Omit `position` to read the current Document. Pass `0` for the state before the first Log entry, or `N` for the state after the first `N` entries in Log order (see `get_log`). A position beyond the end of the Log is an error. The result is the same plain Document JSON, with the component versions in use at that position. Reading this way needs only view access and no open browser tab; it does not change the Document or anyone's View state. This works on both the Local and cloud Workers.

## Browser selection

Results come from an open browser tab viewing the named Document (ADR 0014). An optional viewer id selects a particular tab; if it has disconnected, or no tab is open, the request fails with "no viewer connected": there is no headless fallback. In the cloud only tabs signed in as the caller's Account answer. Each reply is correlated to its requesting socket, and requests wait until the browser has received the server's current Log position.

## Captures and reload

A view capture rasterizes a clone of the current browser viewport, preserving computed styles, form values, scroll offsets, and live canvas pixels. Offscreen nodes are omitted. A Frame capture reads its displayed Canvas or SVG surface, independently of its node container size. Normal browser restrictions on exporting cross-origin image pixels apply.

Component reload updates the catalog, controls, and evaluation without navigating away or resetting the clock. Component modules and their relative helper imports load under a fresh module-generation URL. Use relative imports for helpers that need to reload together. Load failures remain visible on their affected nodes; the rest of the graph continues to work. Reloading does not append a transaction.

## Component files

Components are not files on disk (ADR 0017). With an API key an agent works in its Account's Library through the file tools: `list_files`, `find_files`, `read_file`, `write_file`, `make_folder`, `copy_file`, `move_file` and `remove_file`. Core (`core/…`) is read-only. To add a component as an agent: write its module under `<account>/<name>/`, call `reload_components`, then use `apply_transaction` to add a node with that component. `get_outputs` can immediately inspect it. `list_components` lists Core's components.

## Verification

`npm test` runs the evaluation, agent-tool and Worker tests; `test/worker/mcp.test.js` calls the real `/mcp` endpoint of a `wrangler dev` Worker.
