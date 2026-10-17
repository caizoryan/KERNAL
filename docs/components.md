# Components and reference ports

A component is a plain module under `components/`: `id`, `schema`, `inputs`, `outputs`, and a pure `transform(inputs, data, context)`. Schema fields generate controls; structured fields use JSON, points use the shared point pad, `fold-lines` uses the fold editor, and `ghost-layout` restores the paper editor with draggable paragraphs and word trails. Rich controls emit multi-field edits as one transaction per gesture. A field may be hidden when retained only for migration compatibility.

Typed inputs take the last matching edge value, collect inputs preserve edge order, `ANY` merges packets, and `COLLECTS` groups values by key. Nodes expose an **all** port for whole packets, alongside named ports. Dynamic output names appear after evaluation. Agents can inspect outputs, capture the current view or a Frame, and reload the component catalog through [MCP tools](mcp.md).

Most transforms need only inputs and data. Components declaring `time` receive `context.time`. Components declaring `packetInputs` receive the ordered `context.packets` as well: Frames use this to combine ported drawing commands with marks per edge; the point component uses it to distinguish wired axes from legacy coordinate defaults. The context contains derived values only and never permits writes to a Document.

Variables and functions declare a `relation`; evaluation handles their ordering, invalidation and cycles. Functions persist as entry/body/return node references, and each call evaluates a fresh subgraph. Incoming edges from outside a definition retain their current values. Editing a definition updates its callers without compiling or storing executable functions.

The reference ports also emit named `draw` commands where old layouts consume them. `core/drawing.js` is the compatibility boundary: Frames convert commands to marks for Canvas and SVG, including quadrilateral polygons. Modern transformed groups retain their transform through this boundary. Old malformed groups and unsupported nested command lists remain undrawn so the reference documents preserve their output.

Run `npm test` to compare every captured Frame and exercise the evaluation and document-service seams. Reference coordinates allow `1e-9` point numerical error between browser and Node trigonometry; all other properties and list order must match.

To preview reference documents without changing the captures, copy their folders to a temporary directory and run `DOCUMENTS_DIR=/absolute/path/to/copy npm start`. The six migrated images live in `app/assets/images`; the fixed `/fs/images/` URL alias keeps existing mark URLs working without reading `old/` at runtime.

Nodes can be resized from any edge or corner. Bounds are saved as node `x`, `y`, `width`, and `height`, independently of component data dimensions. A resize previews locally and commits once on release; cancellation restores the previous bounds. Ports stay visible while the controls and artwork scroll within the resized node.
