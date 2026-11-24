# Handles are closures sent over edges

> Superseded in part by ADR 0028: Handles now travel along marks edges instead of Handle edges. The closure stays.

A component offers on-Board editing by outputting a Handle: a closure the Transform returns, which a Frame mounts with an `edit` function and frame-coordinate helpers once a Handle edge is wired into it. The edge is explicit, so the Document records which Frame edits which node. Using a closure lets a Handle run arbitrary pointer interactions (a bounding box, or orbit controls on ⇧ drag for a 3D component) while the Transform stays pure and edits still go through Transactions. We accept that a Handle can't be serialized or inspected by agents or the headless client, which learn a node's editable fields from its schema instead.

## Considered Options

- **Declarative Handle descriptions** (e.g. "a box at x, y, w, h moving fields x and y") interpreted by the environment: serializable and inspectable, but limited to gestures the environment already knows, so each new interaction would need new vocabulary.
- **Implicit Handles** shown for any node with one, without an edge: less wiring, but the Document wouldn't record the relationship.
