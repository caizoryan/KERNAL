# Spec: Ties

Status: ready-for-agent

Read first: `GLOSSARY.md` (Tie, Edge, Muted edge, Cluster, Board, Document, Transaction, View state, Focus), `docs/adr/0010-tie-lists-live-on-edges.md`. This spec uses the glossary's vocabulary throughout.

## Problem Statement

On a busy Board, edges from a few outputs fan out to many inputs and cross the Board as a tangle of independent S-curves (a code-review graph feeding five reviewers draws twenty edges through the same space). Nothing lets the author say "these edges travel together" or "this edge goes round, not through". The only tidying tools are moving nodes and Clusters, which can't route an edge.

## Solution

A **Tie**: a point on the Board that one or more edges are drawn through, side by side, so they read as one cable. An edge may pass through several ties in turn; between ties a bundle runs parallel, and after the last one it fans out to its own inputs. A one-edge tie is a bend point. Ties are authored layout, like node positions and Clusters: saved in the Document, shared, logged and undoable, and invisible to Evaluation.

Reference: the video `Dan_Fessler_-_okay_I_did_ggsimm_s_wire-tie_thing...mp4` (user's Downloads) shows the target behaviour.

## Design

### Document

```js
{
  nodes: { … },
  edges: {
    e1: { from: { node, output }, to: { node, input }, ties: ["t1", "t2"] }, // passes t1, then t2
    e2: { from: …, to: …, ties: ["t1"] },
    e3: { from: …, to: … },                                                  // no `ties`: a plain edge
  },
  ties: { t1: { x: 420, y: 310 }, t2: { x: 610, y: 180 } },                  // board coordinates
}
```

- `ties` is a top-level map, inserted lazily like `clusters`. A tie holds **only its position**.
- Membership and order live **on the edge**: `edge.ties` lists the ties it passes from output to input (ADR 0010). An edge without the field, or with `[]`, is untied. A tie's edges are found by scanning edges.
- A tie id in `edge.ties` that isn't in `document.ties` is ignored when drawing (defensive; edits never produce one).

### Geometry (`core/ties.js`, DOM-free, tested)

All derived each render; nothing below is stored.

- **Route**: an edge's points are its output port, each of its ties' slots in order, then its input port.
- **Direction** at a tie: unit vector from the mean of the points its edges arrive from (each edge's previous point: output port or previous tie's slot centre) to the mean of the points they leave to (next tie or input port). Bars sit perpendicular to it. Degenerate (zero length) falls back to horizontal.
- **Slots**: the tie's edges are sorted by where they arrive from, projected onto the bar's axis (perpendicular to the direction), and spaced `--tie-pitch` apart (default 6), centred on the tie's position. The previous point uses the previous tie's *slot*, so a chain inherits order and never twists. Ties are resolved upstream first; a cycle of ties (possible only in pathological documents) breaks by tie id.
- **Curve**: each stretch between consecutive route points is a cubic Bézier. At a port the tangent is horizontal (as today); at a tie it is the tie's direction, the same for every edge in it. Handle length per end is `max(40, length / 2)` for port ends (today's rule, so an untied edge draws identically) and `length / 3` for tie ends, `length` being the stretch's chord.
- `curvePoints` / `curveAt` (`app/board.js`) generalise to a route: `routeAt(route, t)` by parameter across stretches, `routePoints(route)` for band-select hit testing. The mute dot stays at 0.85 along the whole route.

### Rendering (`app/board.js`, `app/style.css`, `app/tokens.css`)

- `EdgeView` draws its route as one `path` (`M … C … C …`); hit stroke, markers and mute dot unchanged.
- `TieView` per tie, drawn above edges in `svg.edges`: a bar across the bundle (slot span + padding each side, rounded caps), stroke `--edge-marker`. Hover takes the edge hover tint; selected is `--red`. A one-edge tie is the same bar, short.
- A tie is hidden (`focus-hidden`) when all its edges are hidden.
- Tokens: `--tie-pitch: 6`, `--tie-width` (bar thickness), `--tie-padding`.

### Edits (`core/edits.js`, tested in `test/edits.test.js`)

New:
- `tieEdges(document, edgeIds, { id, x, y, crossings })`: inserts the tie and, per edge, inserts `id` into its `ties` at the index of the stretch it was crossed on (`crossings[edgeId]`). Into an existing tie (`id` already in `document.ties`): only the membership change. Name: "tie edges" / "add to tie".
- `untieEdge(document, edgeId, tieId)`: removes `tieId` from that edge's list; removes the tie if no edge still holds it. "untie edge".
- `moveTies(document, ids, dx, dy)`.
- `removeTies(document, ids)`: removes the ties and strips them from every edge's list. "delete ties".

Changed, so a tie never outlives its last edge (all in the same Transaction):
- `removeEdges`, `removeNodes`: also remove ties that end up with no edges.
- `replaceNodes`: edges are cloned, so kept edges keep their `ties`; ties held only by dropped edges are removed.
- `addNodeOnEdges`: the new edges are untied; ties left empty are removed.
- `moveNodes` (and cluster label drags): also moves every tie whose edges all have both ends in the moved set. Selected ties move with the selection.
- `copyNodes` / `pasteNodes`: the clipboard carries ties held by at least one copied edge (`{ nodes, edges, ties }`); paste inserts new ties offset by (dx, dy) and remaps the pasted edges' lists. Today `pasteNodes` spreads the old edge, which would keep old tie ids; this must be fixed with the feature.
- `duplicateNodes`: **inside** edges (both ends duplicated) get copied ties, offset, holding only inside edges; **outside** edges (one end left behind) keep the original tie ids, so the copy joins the existing bundle.
- `muteEdges`, `reorderEdges`, `swapConnections`, `mergeNodes`, `connect*`: check each; edges they rebuild rather than clone come out untied, and any tie left empty is removed.

A shared helper (`emptiedTies(document, operations)` or similar) works out which ties a set of edge removals/rewrites leaves empty, so every edit uses one rule.

### Gestures (`app/board.js`, add to the gesture table at the top)

- **⌥ drag background**: draws a tie line (shown like `.drawing`). Live hint near the pointer: "add a control point" (1 edge crossed), "tie N edges" (several), "add N edges to tie" (line ends on an existing tie's bar), nothing (no crossings). On release: one Transaction via `tieEdges`. A new tie goes at the mean of the crossing points. An edge already in the target tie is skipped.
- **Click a tie's bar**: selects it (⇧ adds). **Drag** moves the selection (ties included), live, one Transaction on release.
- **⌥ click an edge** where it passes through a tie: unties it from that tie (hint "untie").
- **⌫**: deletes the selection; selected ties are removed via `removeTies` in the same Transaction as any nodes and edges.
- **⇧ drag (band select)**: also selects ties whose position is in the region.
- View state: `selection` gains `ties: []` (default in `BLANK_VIEW`); Escape clears it.

### Glossary

**Tie** is already added (next to Cluster). No further terms.

## Out of scope (first version)

- Physics (sagging, springy follow). Can come later as a drawing-only effect on the animation-frame loop.
- Pinning a tie's angle by hand. Can come later as an optional `angle` field on the tie, without migrating anything.
- Tying selected edges with a key or command (T / ⌘K); the ⌥ line is the one way in.
- An Inspector view of a tie's edges.
- Colouring edges by the kind of value they carry (would make touching bundles viable: `--tie-pitch: 3`).
- Agent tools beyond what transactions already allow: agents edit `ties` and `edge.ties` with ordinary operations.

## Decisions

1. Ties live in the **Document**, not View state.
2. Ties are **independent**; an edge passes through several in order (not one bundle record per group).
3. **No physics** in the first version.
4. A tie's **angle is derived** from its edges; a tie stores only `{ x, y }`.
5. **Slot order is derived** from where each edge arrives from, so chains inherit order.
6. Membership is an **ordered list on the edge** (ADR 0010).
7. A tie with no edges left is **removed in the same Transaction**; one-edge ties stay.
8. **Splicing** a node onto an edge leaves the new edges untied.
9. **Copy/paste/duplicate**: inside edges get copied ties; outside edges share the originals.
10. **⌥ drag** across edges creates a tie at the mean of the crossings.
11. Ties are **selectable** (click, drag, ⌫, band select).
12. Ties **move with nodes** when every edge through them has both ends in the moved set.
13. **⌥ drag onto a bar** adds edges; **⌥ click** an edge at a tie unties it.
14. **Chain of cubics**: horizontal at ports, the tie's shared direction at ties; edges **6 apart** (`--tie-pitch`); each tie drawn as a **bar**.

## Testing

- `test/ties.test.js`: routes, directions, slot order (including a two-tie chain keeping order, and edges re-sorting when a source node moves), an untied edge's path equal to today's `curve`, degenerate direction.
- `test/edits.test.js`: every edit listed above, especially empty-tie removal in one Transaction, undo restoring edges and ties together, paste remapping tie ids, and duplicate's inside/outside split.
- In the app: tie three edges with ⌥ drag, chain a second tie, move a source node, duplicate a target node, delete edges until the tie disappears, and undo each step.

## Issues

1. `issues/01-route-drawing.md`: prefactor, edges drawn and hit-tested along a route; untied edges unchanged.
2. `issues/02-tie-edges.md`: ⌥ line creates a tie; storage, angle, slots, bar. Blocked by 01.
3. `issues/03-tie-chains.md`: an edge through several ties, order kept along a chain. Blocked by 02.
4. `issues/04-select-move-delete.md`: ties in the selection; drag, ⌫, band select. Blocked by 02.
5. `issues/05-empty-tie-cleanup.md`: every edge-removing edit removes emptied ties. Blocked by 02.
6. `issues/06-move-with-nodes.md`: ties carried by node and Cluster moves. Blocked by 04.
7. `issues/07-edit-tie-membership.md`: ⌥ onto a bar adds, ⌥ click unties. Blocked by 02, 05.
8. `issues/08-copy-paste-duplicate.md`: clipboard carries ties; duplicate's inside/outside rule. Blocked by 02.
