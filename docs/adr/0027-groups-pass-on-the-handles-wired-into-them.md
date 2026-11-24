# Groups pass on the Handles wired into them

> Superseded in part by ADR 0028: Handles reach groups and Frames along marks edges, not `handle` inputs. Placements, levels, pass-through and Entering a group stay.

A circle inside a group should be editable in the Frame where the group is, moved and turned with the group. A group node gets a collecting `handle` input, and the Handle it outputs carries the Handles wired into it, each with its source node, plus the group's matrix (its children's points → its own) and its children's box. The Frame flattens that tree into **placements**, one for each path a Handle takes to it. Each placement has a key (the node ids along the path), its parent placement and its matrix into the Frame. A nested Handle is mounted in a wrapper element that carries that matrix as a CSS transform. Its `point`, `client` and `scale` are carried through the same matrix, so no component knows it is nested. Grips and dots are sized by the inverse of the wrapper's scale, so they keep their usual size. A drag's offset is taken back through the matrix's linear part before a Handle's `move` sees it, so a nested node follows the pointer, nudges included. Code: `core/handles.js` (`placementsOf`, `pickAt`, `enterAt`, `parentSelection`).

How deep a viewer is in the groups is never stored. It follows from the selection. A click tries the parents of the selected nodes' placements first, deepest first, and then the top level. A double-click on a selected group picks among its children. Esc selects the parents.

## Considered Options

- **Implicit nesting from the marks edges** (a group picks up the Handle of whatever feeds its `marks`): less wiring, but the Document would no longer record which Frame edits which node, which ADR 0008 decided against.
- **Each Handle told about its group's transform** (rotated grips, local maths in every component): every Handle in the library would change, and new ones would get it wrong. A CSS transform plus mapped `point`/`client` leaves them as they are.
- **The entered group as View state**: one more thing to keep in step with the selection, undo and other viewers. Deriving the depth from the selection gives the same Figma behaviour with nothing to go stale.

## Consequences

- `group` and `frame` pass Handles on as **levels**: each has a place of its own, clicked as a whole and double-clicked into. A Frame's matrix is the identity, because its marks reach the next node unmoved, and its own Handle is a box over its page.
- Components that keep their marks where they were (the effects, `recolour`, `clip`, `mask`, `vectorize`, `intersections`) and `repeat` **pass Handles through** instead: their Handle is `{ passThrough: true, children, matrix? }`, with no place of its own, so the Handles inside stand at the same level as if the component weren't there. Otherwise a circle → glow → grain → group chain would need a double-click per effect. A pass-through node is selected on the Board or in the Outline, never in a Frame. `shader` moves its picture by `x`/`y`, so its pass-through carries that translation. `repeat` passes its Handles to its first copy only, which never moves.
- `dither`, `duotone-dither`, `grain` and `lens-blur` lost their own Handles (origin, focus and size dots) to become pass-throughs. Their origins and focus are set in the Inspector.
- Components whose marks can't be mapped by a flat matrix (`accordion`, `ribbon`, `swirl`) don't pass Handles on, and `columns`, `kaleidoscope` and `union` don't yet.
- A Frame wired into another Frame is a second path for every Handle in it. Esc from a node at the top of the inner Frame therefore selects the inner Frame.
- A node whose Handle reaches a Frame by several paths is mounted at each. A nudge moves it along the first path's on-screen direction.
- ⇧ on a Handle's own drag locks to its local axes. A group move's ⇧ locks to the Frame's axes.
