# Spec: References

Status: ready-for-agent

Read first: `GLOSSARY.md` (Reference, Edge, Node, Variable, Inspector, Board, Focus, Muted edge, Transaction, View state), `docs/adr/0011-references-are-edges-that-outlive-their-source.md`. This spec uses the glossary's vocabulary throughout.

## Problem Statement

Every connection is a drawn edge. On a busy Board most of the tangle is long edges that only carry a value somewhere far away: a colour into every path, every path's marks into one Frame. The only wireless connection is a Variable, which needs a writer node and a reader node per value. There is no way to say "this field takes that node's output" without drawing it, and no way to read or change where an input comes from without following its edge across the Board.

## Solution

Pressing `@` in an input's Inspector row opens a search; picking a source there makes a **Reference**: an ordinary edge, picked instead of drawn, that the Board doesn't draw except faintly while either end is selected. `@name` is a Variable; `@node.output` is a node's output. Every wired input, drawn or referenced, shows its source as an `@` chip in the Inspector, so any connection can be read and rewired there. A node's id becomes its name: shown on its header, renamable, and what you search for after `@`.

## Decisions (from grilling, in order)

1. `@` reaches Variables and node outputs. Autocomplete offers both; a `.` makes it a node.
2. A node is referred to by its id, which becomes its name and can be renamed.
3. A Reference is stored as an Edge marked as a reference, not as text in node data.
4. Every wired input shows its source as an `@` chip, drawn edges included; picking a new source rewires, clearing it cuts the edge.
5. A Variable carries one value. (No saved Document has a multi-value Variable: `wilson-lockup-landscape` and `wilson-two-branch2` each use single-value ones.)
6. `@name` without a dot is always a Variable. Picking a node in the search adds the dot and lists its outputs; a stored node Reference always names its output.
7. The search offers only sources of the input's kind. A Reference that stops matching later (its source changed) shows as an error and the input keeps its own value.
8. Every input gets an Inspector row, including inputs without a field (`marks`, `handle`). A collecting input shows one `@` row per edge, in edge order, plus an empty row to add one.
9. The Board marks a referenced input with `@` (hover shows the source, click selects it) and draws the Reference as a faint dashed line only while either end is selected. Focus counts References like any edge.
10. Copying a node keeps its References to nodes outside the copy; References between copied nodes point at the copies. Drawn edges are unchanged (only those between copied nodes are kept). Pasted into a Document where the source doesn't exist, a Reference is kept, broken (decision 11).
11. Deleting a node leaves the References to it in place, broken: shown in red, their inputs falling back to node data, working again once a node of that name exists (undo, or paste one back).
12. A node is renamed from its header (double-click) or a name row at the top of the Inspector.
13. A Reference is only ever made by picking a source in the search (or, for agents, by the `connect` transaction the search sends). Text is never read as a Reference, so a field's text is always just text: `@woodgreen` typed into a string field is that string.
14. Pressing `@` in a field's text opens the search in place; Escape closes it and leaves the `@` typed in the field. A Control without text entry (a colour, a slider) has an `@` button that opens the same search.

## Design

### Document

```js
edges: {
  e1: { from: { node: "palette", output: "colour" }, to: { node: "leftPath", input: "fill" }, reference: true },
  e2: { from: { variable: "armSpan" }, to: { node: "leftPerson", input: "span" }, reference: true },
  e3: { from: { node: "leftPath", output: "marks" }, to: { node: "frame", input: "marks" } }, // drawn
}
```

- `reference: true` marks a Reference. Absent means drawn. Toggling it is how an edge switches between drawn and referenced; nothing else about the edge changes.
- `from.variable` names a Variable. Only References use it; drawn edges still go through `read-variable`.
- A Reference may name a node or Variable that doesn't exist (decision 11). A drawn edge never does.

### Variables (decision 5)

- `create-variable` takes one input, `value`; `read-variable` outputs one, `value`. Both keep `name`.
- Migration for the two Documents above: the one edge into each writer moves to `value`, and each reader's outgoing edges take their `output` from the old name to `value`.

### Evaluation (`core/evaluate.js`)

- A Reference from a node is an edge like any other: ordering, cycle detection, `wired`, packets.
- A Reference from a Variable delivers the value its writer's `value` input receives, and orders after the writer, as reader edges do today in `evaluationEdges`.
- A **live** Reference has an existing source, and its source's kind matches the input's kind. The source's kind is the output's declared kind, or for a Variable, the declared kind of whatever feeds its writer. A Reference that isn't live is treated like a muted edge: the input falls back to node data, and the input isn't listed in `wired`. Evaluation reports each such Reference, with a reason (`missing` or `kind`), so the Inspector and Board can show it.

### Inspector (`app/inspector.js`)

- A row for every input of the selected nodes (decision 8). A field's row keeps its Control while unwired; an input without a field shows only its source, or an empty slot.
- A wired row shows its source as an `@` chip in place of the read-only value: `@node.output` or `@variable`. A broken or mismatched Reference's chip is red with its reason. Clicking the chip opens the search to pick another source; its × removes the edge.
- **The search** (decisions 13, 14) opens when `@` is pressed in a field's text, from a row's `@` button (Controls without text entry, and inputs without a field), or from a chip:
  - It sits in place of the field, with what's typed after `@` as its query.
  - Variables first, matched by name, then nodes. Only sources of the input's kind (decision 7).
  - Choosing a node lists its outputs of the input's kind; a node is never picked without one (decision 6).
  - Enter on a result makes one Transaction: a `connect` with `reference: true`, replacing the input's edge (or, on a collecting input, the edge in that row).
  - Escape closes the search and puts the caret back in the field with `@` and the query still typed, as plain text. Opened from a button or chip, Escape just closes it.
  - The search never makes a Reference from text alone, so nothing typed needs escaping.
- A collecting input shows one row per edge, in edge order (draggable, as today), plus an empty row to add one.
- Each wired row offers "draw as wire" / "make reference" to toggle `reference`.
- A name row at the top shows the node's id and renames it (below).

### Board (`app/board.js`, `app/style.css`)

- References aren't drawn, except as a faint dashed route while either end is selected.
- A referenced input port shows an `@` marker. Hovering shows `@source`; clicking selects the source node. A broken Reference's marker is red.
- The node header shows the id (the name), with the component name small beside it. Double-click to rename.
- Focus (linked, neighbours) counts References both ways, like any edge.

### Renaming (`core/edits.js`)

`renameNode(document, id, newId)` is one Transaction that rewrites the node's key and every mention of it: edges (`from.node`, `to.node`, References included), ties left as they are (they live on edges), and cluster membership. It refuses a name that's taken, empty, or contains `.` (decision 6). References that were broken because they named `newId` start working, because they match by name. Each viewer's selection is View state on the server (ADR 0002), so the server remaps it alongside the Transaction.

### Copy, paste, delete (`core/edits.js`)

- `copyNodes` also takes References whose source is outside the copy. `pasteNodes` remaps References whose source was copied, and keeps the rest pointing where they did, even when that source doesn't exist in the Document pasted into (decision 10).
- `removeNodes` removes the node's drawn edges and every edge **into** it, and leaves References **from** it in place, now broken (decision 11).

### Agents

- An agent makes a Reference with the same Transaction the search sends: `apply_transaction`'s `connect` edit with `reference: true`, and `from` naming a node and output, or `{ variable }`. No `@` text is parsed anywhere, in the Inspector or over MCP.
- A `set` operation that writes `"@palette.colour"` into node data stores that string, like any other value.
- `get_document` returns References like any edge.

## Out of scope

- Expressions (`@a.width + 10`) and conversions between kinds. A conversion can be its own component later.
- Reaching inside an output's value (`@node.torso.width`).
- Multi-value Variables.
