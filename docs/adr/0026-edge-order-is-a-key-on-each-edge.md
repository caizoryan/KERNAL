# Edge order is a key on each edge

A collecting input gathers its values in edge order, and any other input takes the last, so the order of the edges into an input changes what a node receives. That order used to be the order of the Document's `edges` keys. Automerge (ADR 0015) keeps a map's keys sorted, so that order was lost every time a server loaded a Document or merged two copies: edges came back in id order, and a reordering never survived a reload.

Each edge now carries its place as `order`, a fractional index: a string key compared only with the keys of the other edges into the same input. A new edge gets a key after the last one on its input. Moving an edge sets its key to one between its new neighbours, and reordering changes as few keys as it can, so dragging one row in the Inspector changes one key. Edges with the same key are ordered by id. An edge without a key (from before keys, or inserted by raw Operations that skip `withEdgeOrder`) comes before every keyed edge, in the order of the Document's keys, so Documents made before keys evaluate as they did until their edges are reordered. Code: `core/edge-order.js`.

## Consequences

- A move is one `set` of one field: it merges like any other change. When two copies move the same edge one move wins, and when they move different edges both hold. An edge never appears twice or goes missing.
- Two copies inserting at the same place at the same time can pick the same key; the id tie-break still gives one order, the same in every copy.
- Edits that copy edges (paste, duplicate, replace) copy their keys, so the copies keep their order among themselves. Swapping and merging nodes keep each edge's key on its new input, where it is compared with that input's keys.
- Keys grow by about one character each time the same gap is split, which a Board never does often enough to matter.

## Rejected

- **A list of edge ids** (per input or for the whole Document): Automerge has no list move, so two copies moving the same edge leave it in the list twice, and the list and the `edges` map can disagree after a merge. Every read would have to repair both.
- **`edges` as a list**: the same merge behaviour, and every `["edges", id, …]` path in edits, ties and References would change.
