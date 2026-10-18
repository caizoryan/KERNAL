# Components and reference ports

A component is a plain module under `components/`: `id`, `schema`, `inputs`, `outputs`, and a pure `transform(inputs, data, context)`. It may also export a `display` (below). Schema fields are shown by the **Inspector**, the hideable panel beside the Board (`I` toggles it), which offers one Control per field of the selected nodes: structured fields use JSON, a field fed by an edge is read-only and shows the value it receives, and kinds a Display edits richly (`slider`, `point`, `ghost-layout`, `fold-lines`) fall back to a number input or JSON editor there. Across several selected nodes, nodes with equal values share a row. Edits are live while gesturing (previewed, not sent) and one transaction when done. A field may be hidden when retained only for migration compatibility; the Inspector leaves hidden fields out.

## Displays

A component's `display` export is the UI on its node's body: `export const display = await loadDisplay(() => import("../app/displays/slider.js"), "SliderDisplay")` (`core/display.js` gives `undefined` on the server and in tests, which import components without a DOM). A Display is called with `{ data, result, edit, editFields, view, setView, editor }` and returns an element. `data` and `result` are accessors for the node's data and evaluation result; `edit(field, value, live)` and `editFields(fields, live)` edit the node (live edits are previewed, a final edit is one transaction); `view`/`setView` are the node's per-viewer view state; `editor` is what an editable Frame needs (selection, results, per-node `edit`, the Board's `zoom`). Examples: `slider`, `slider2D`, `ghost`, `fold`, the preview Displays of `text`, `rect`, `circle` and `line`, and `frame`.

## Handles

A component outputs a `handle` (kind `handle`) from its Transform: a closure `{ hit(point), mount(ctx) }` that a Frame mounts once a `handle` edge is wired into its `handle` input and the node is selected (ADR 0008). `hit` takes a point in the Frame's points and says whether the node's drawn marks are there, which is how clicking in a Frame selects a node. `mount(ctx)` returns the element placed over the marks, with `ctx`: `data()` and `inputs()` (the node's data and the resolved inputs its Transform received), `wired()` (the input slots fed by an edge), `edit(fields, live)`, `point(clientX, clientY)` and `client(x, y)` converting between client pixels and the Frame's points, `scale()` (client pixels per point), `frameZoom()` and `boardZoom()` (its two factors), `track(run)` for reactive updates and `cleanup(fn)` for unmounting. `core/handles.js` has the shared field maths and the box and dot mounts; a wired field is never edited.


Evaluation results are `{ outputs, inputs, wired }` per node: `inputs` is what the Transform received and `wired` lists the input slots fed by an edge or variable (Displays and the Inspector use both).

Typed inputs take the last matching edge value, collect inputs preserve edge order, `ANY` merges packets, and `COLLECTS` groups values by key. Nodes expose an **all** port for whole packets, alongside named ports. Dynamic output names appear after evaluation. Agents can inspect outputs, capture the current view or a Frame, and reload the component catalog through [MCP tools](mcp.md).

Most transforms need only inputs and data. Components declaring `time` receive `context.time`. Components declaring `packetInputs` receive the ordered `context.packets` as well: Frames use this to combine ported drawing commands with marks per edge; the point component uses it to distinguish wired axes from legacy coordinate defaults. The context contains derived values only and never permits writes to a Document.

Variables and functions declare a `relation`; evaluation handles their ordering, invalidation and cycles. Functions persist as entry/body/return node references, and each call evaluates a fresh subgraph. Incoming edges from outside a definition retain their current values. Editing a definition updates its callers without compiling or storing executable functions.

The reference ports also emit named `draw` commands where old layouts consume them. `core/drawing.js` is the compatibility boundary: Frames convert commands to marks for Canvas and SVG, including quadrilateral polygons. Modern transformed groups retain their transform through this boundary. Old malformed groups and unsupported nested command lists remain undrawn so the reference documents preserve their output.

Run `npm test` to compare every captured Frame and exercise the evaluation and document-service seams. Reference coordinates allow `1e-9` point numerical error between browser and Node trigonometry; all other properties and list order must match.

To preview reference documents without changing the captures, copy their folders to a temporary directory and run `DOCUMENTS_DIR=/absolute/path/to/copy npm start`. The six migrated images live in `app/assets/images`; the fixed `/fs/images/` URL alias keeps existing mark URLs working without reading `old/` at runtime.

Nodes can be resized from any edge or corner. Bounds are saved as node `x`, `y`, `width`, and `height`, independently of component data dimensions. A resize previews locally and commits once on release; cancellation restores the previous bounds. Ports stay visible while the controls and artwork scroll within the resized node.
