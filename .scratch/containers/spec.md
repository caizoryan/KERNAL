# Containers

Status: ready-for-agent

Replace Clusters with Containers: nodes whose Board box holds other nodes (ADR 0032; GLOSSARY: Container, Stub).

## Decisions

1. **Membership and edges are both real.** Dropping in = one Transaction: add membership + insert an edge into the Container's drop input (if the dropped node has an output that input accepts; otherwise membership only, no error). A member may be unwired; a non-member may be wired in explicitly.
2. **The node is the box.** A Container node's card grows into a box: header (title, fields), members inside, ports on the box edges.
3. **One box per node, Containers nest.** A node is a member of at most one Container. Moving a Container moves its members, recursively.
4. **Clusters are removed.** `document.clusters`, `groupNodes`/`ungroupNodes`, cluster drawing, the rename-group label: all go. Existing Clusters are dropped by a migration; members stay where they are.
5. **Components opt in** by naming their drop input (e.g. `export const container = "marks"`): `group`, `columns`, `union`, `kaleidoscope`, `frame`. Library components may too.
6. **Stub is derived.** An edge from a member into its own Container's drop input is drawn as a Stub, 15–20px off the member's output, ending there. Other edges from members (e.g. `n → g.x`) are drawn as normal wires to the header port. Nothing is stored on the edge.
7. **Leaving unwires.** Dragging a member out removes membership and its drop-input edge in one Transaction (undo restores both). Other edges stay.
8. **Edge order:** a dropped node's edge goes last (`withEdgeOrder`). Board position never changes edge order.
10. **Membership is a field on the member:** `nodes.<id>.container = "<container id>"`; Containers hold no list. The members of a Container are derived (indexed once per Document change). Merges keep "at most one" (one value per field).
11. **Positions stay absolute.** Moving a Container writes every nested member's `x`/`y` in the same Transaction.
12. **Lifecycle.** Deleting a Container removes its members' `container` fields in the same Transaction (members stay, loose). `renameNode` rewrites `container` fields. Copy/paste/duplicate keeps a member's `container` only if its Container is copied too (remapped to the copy), else pasted loose. Edits refuse a membership that would close a loop; a loop that arrives by merge is ignored (that membership is treated as absent, the node shown loose), never an error.
9. **Gestures.** Plain drag keeps a member inside (the box grows). Holding ⌘ *during* the drag (not at press, where ⌘ is pass-through) releases it from its box; the target box (another Container, or the Board) is highlighted; release moves it there, possibly straight into another Container. A non-member dropped over a box (highlighted before release) joins it with no modifier.

## Open

- **Name.** The user wants to rename `group` to "transform" later, but GLOSSARY's **Transform** is a component's pure function. Pick another name or rename the glossary term first.
- **Frame as a Container:** its card is mostly its rendered display; where members sit next to it needs a design pass.
- **Agents/MCP:** an edit for membership (e.g. `addToContainer` / `removeFromContainer`) next to `groupNodes`'s removal; update the MCP edit list and `worker/generated/docs.json`.
- **Containers holding things that aren't marks** (`keyframes`, lone `number`) now need a working Container; confirm that's acceptable in practice.
