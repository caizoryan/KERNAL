---
status: accepted
---

# Handles cross function calls

ADR 0028 stopped Handles at a function call. That made a Function a poor way to repeat a drawing you still want to shape on the Frame: the snowflake arm, called six times with different timings, could only be tuned in the Inspector. Handles now leave a call like any other marks path.

A call already evaluates its body, Handles included, so crossing costs nothing more to evaluate. The call passes on the Handles that reach its return node: each return input's arriving Handles leave on the call's output of the same name (Muted Handles on an edge into the return keep them back, as anywhere). They leave wrapped in a pass-through Handle that carries the call's nested `results`. Code: `callHandles` and `forwardedHandles` in `core/evaluate.js`, `placementsOf` and `placementInputs` in `core/handles.js`.

ADR 0028 named two problems:
- **Drawing right.** A body node evaluated on the Board, outside any call, has no arguments, so its `inputs` are not what a call drew. A placement inside a call keeps that call's `results`, and a Handle reads its node's inputs from them (`placementInputs`). Each call's copy draws where that call put it.
- **Shared edits.** Dragging a copy edits the body node, so every call follows. That is what a Function means: to make a field differ per call, make it an argument.

## Consequences

- A call's placements are keyed with the call's id (`arm-3:333ae285/…`), so each copy is its own placement. A kaleidoscope or columns places each call's copy through its own wire matrix.
- Selecting a body node mounts its Handle in every copy at once, and a group move or nudge moves the shared node once.
- Muted Handles on the edge out of a call hide that call's Handles: the per-call switch ADR 0028 left for later.
- Which inputs a Handle may edit is still worked out from the Board's results: an input fed by an argument counts as wired, and a Handle that would write back through it (`editOutput`) stops at the call.
- Nested calls nest their keys and their `results`.

## Considered Options

- **Keep the cut-off**: simple, but a repeated drawing can't be shaped where it is seen.
- **Mount only the copy clicked**: less busy, but it needs the clicked placement kept in View state. Seeing every copy move is useful feedback, so all copies mount until that proves noisy.
