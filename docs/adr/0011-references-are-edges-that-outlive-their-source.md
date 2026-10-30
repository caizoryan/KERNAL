# References are edges that outlive their source

A Reference (`@node.output` or `@variable`, picked from the Inspector's `@` search) is stored as an ordinary edge marked `reference: true`, not as text in the input's node data. Evaluation, `wired` inputs, Focus, copy and paste, and renaming already understand edges, so a Reference is just a different way to make and show one, and switching an edge between drawn and referenced is one flag. Node data also keeps the kind its schema declares, instead of a number field sometimes holding the string `"@x.y"`. Unlike a drawn edge, a Reference may name a node or Variable that doesn't exist: deleting its source leaves it broken but visible, like a spreadsheet formula, and because a node's id is its name it reconnects when a node of that name exists again.

## Consequences

- Edges are no longer guaranteed to point at an existing node. Every reader of `edges` must go through evaluation's notion of a live edge, or handle a missing source.
- Renaming a node rewrites the edges that mention it, and a rename can bring broken References back to life.

## Rejected

- **References as text in node data**: every consumer of edges (ordering, cycles, Focus, rename, paste) would need a second path that parses field values, and a field's value would stop matching its kind.
- **Removing References with their source, like drawn edges**: simpler, but inputs would quietly lose their connection, and the intent would be lost.
