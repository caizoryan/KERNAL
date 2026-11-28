# Containers replace Clusters

Grouping nodes on the Board is now done by Containers: a node whose component names a drop input (`group`, `columns`, `union`, `kaleidoscope`, `frame`) is drawn as a box holding its members, and dropping a node in makes it a member and wires it into that input. Clusters, the box-only grouping, are removed, and the Clusters already in Documents are dropped (their members stay put; their labels are lost). We chose this over keeping Clusters next to Containers, or converting them into a box-only Container component, so there is one way to group with one nesting rule: a node is in at most one Container, and Containers nest.

## Consequences

- Membership and wiring are separate facts, both in the Document: a member may be unwired (a colour feeding a member), and a node outside may still be wired in. Dropping in adds both in one Transaction; dragging out (⌘ held during the drag) removes both; any other edge stays.
- A Stub is worked out, never stored: an edge from a member into its own Container's drop input is drawn as a short line off the member's output.
- Board position never changes edge order: a dropped node's edge goes last, as every new edge does.
- Nodes that only organise (a `keyframes`, a lone `number`) can be grouped only inside a Container that does something.
