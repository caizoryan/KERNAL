# Movable Handles say how their node moves

A group move (or a nudge) changes several nodes at once, but a Handle is a closure (ADR 0008) and only it knows what "move" means for its node: a rect's `x`/`y`, a circle's centre, nothing at all for a camera orbit. So a Handle may offer a pure `move(origin, dx, dy, wired) → fields` beside `hit` and `mount`, callable without mounting; the Frame (or the Board, for a nudge) asks every selected movable Handle for its fields, previews them together and makes one Transaction. A Handle's own single-node drag goes through the same `move`. Handles still never edit on their own behalf during a group move: the Board's live preview is one slot per gesture, so separate per-Handle edits would overwrite each other.

## Considered Options

- **The Frame derives moves from the schema** (nudge `x` and `y` in the `transform` group): no work per component, but wrong for components whose position isn't `x`/`y`, and it moves nodes whose Handle never offered to be moved.
- **Each mounted Handle edits its own node in response to a broadcast drag**: no new verb, but N Transactions per gesture, previews fighting over one slot, and only mounted Handles could take part.
- **`move` returned from `mount`**: ties moving to being mounted; the pure verb can be tested without a DOM.

## Consequences

Movability is opt-in: a Handle without `move` is skipped by a group move, as is any field it reports wired. Scaling a selection together is deliberately left out; it would need a second verb (`scale`) with this same shape.
