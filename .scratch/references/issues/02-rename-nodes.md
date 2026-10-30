# 02: Rename nodes

**What to build:** A node's id is its name (`GLOSSARY.md`, Node). The node's header on the Board shows its id, with the component name small beside it. Double-clicking the header, or editing a name row at the top of the Inspector, renames the node in one undoable Transaction that rewrites the node's key and every mention of it: edges (both ends), and cluster membership. Each viewer's selection (View state on the server, ADR 0002) follows the rename. A name that is taken, empty, or contains `.` is refused with a visible reason. Spec: `.scratch/references/spec.md` (decisions 2, 12, "Renaming").

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] The header shows the id and the component name
- [x] Renaming from the header and from the Inspector both work, and one undo restores the old name and every edge
- [x] Edges into and out of the node, its ties and its cluster membership survive the rename
- [x] A selected node stays selected after its rename, in every viewer
- [x] Taken, empty and dotted names are refused
- [x] Node `--test` tests cover the rename edit (edges, clusters, refusals, undo inverse)

**Notes:** `renameNode` and `renameInView` in `core/edits.js` (node keeps its place in node order; transaction carries `rename`). The server stores `rename` in the Log, reverses it for undo/redo, and moves every viewer's View state (`views.rename`, called from `broadcast`); the browser channel follows at once and rolls back if rejected. Header shows id plus small component name, double-click renames; Inspector has a name row for a single selected node; agents get a `renameNode` edit. Checked by hand in the Board (refusal reason, rename, selection follow, undo); not checked with two tabs open at once, or pinned nodes.
