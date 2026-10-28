# Tie lists live on edges

A Tie is stored as just its position (`ties: { id: { x, y } }`); which ties an edge passes through, and in what order, is an ordered list on the edge (`edge.ties`). The order is a property of each edge (an edge can pass through several ties, and two edges can share one tie but not the next), so it belongs there. Many edits rebuild edges under new ids (`replaceNodes` clones them, paste and duplicate copy them), and a list on the edge travels with every clone for free, where a list on the tie would need each of those edits to rewrite tie records. `muted` already sets the precedent of Board-only data kept on the edge.

## Consequences

- Finding a tie's edges means scanning all edges. Cheap at Board sizes.
- A tie can be left with no edges, so every edit that removes or rebuilds edges also removes ties it leaves empty, in the same Transaction.
- Copying must remap or keep tie ids on purpose: a spread of the old edge silently keeps the original ids.

## Rejected

- **Edge ids on the tie**: an edge's order through several ties would have to be inferred (e.g. by distance along its path), which is fragile, and every edit that re-ids edges would have to update ties.
- **Both, kept in sync**: two sources of truth for one relation.
- **One bundle record holding edges and a list of points**: simpler slot logic, but an edge couldn't leave one bundle and join another, and a one-edge bend point would need a second concept.
