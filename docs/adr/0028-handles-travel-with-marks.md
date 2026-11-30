---
status: accepted
---

# Handles travel with marks

Since ADR 0027, every link in a chain needs two parallel edges, one for marks and one for the Handle, and a missing Handle edge silently stops a node being editable. A node's Handles now travel along the edges that carry its marks: drawn edges, References and Variables alike. There are no `handle` ports or Handle edges any more. Evaluation works out the Handles reaching each node from its marks inputs. A component's own Handle is still a closure (ADR 0008), now an output that is not a port. The marks edges still record which Frame edits which node, which was ADR 0008's reason for explicit edges.

Every Frame that shows a node can edit it. Two switches turn this off:
- a Frame setting turns off every Handle in that Frame;
- **Muted Handles** on a marks edge, a square beside the edge's mute dot on the Board, passes the marks but not the Handles.

A muted edge carries neither.

How a component forwards the Handles on its marks inputs is declared once in the component, not built in its Transform:
- **pass-through** (the default): the Handles keep their places, optionally moved by a matrix (`shader`'s `x`/`y`);
- **level** (`group`, `frame`): one place of its own, with its children inside through its matrix (ADR 0027);
- **first copy** (`repeat`);
- **none** (`accordion`, `ribbon`, `swirl`: their marks can't be mapped by a flat matrix).

`union` is a level too: its outline is a box you click, and you double-click into the shapes it merges. `columns` and `kaleidoscope` are levels that place each wire somewhere of its own. Their Handle gives `wireMatrices`, one matrix per wire into `marks`, counted as the Transform's collected list counts them. Evaluation then puts each wire's Handles through its own matrix: its column's offset, or the turn and flip of the first copy that draws it. A wire with a null matrix, such as a source with no copy, keeps its Handles back.

Every marks input forwards by default, including a clip's or mask's `mask`, glass's `shape` and the shapes union, intersections and squiggle consume, so those can be edited in place. A component can opt an input out (`handles: false`). Code: `forwardedHandles` in `core/evaluate.js`, `framePlacements` in `core/handles.js`, `muteHandles` and `handleEdgesOf` in `core/edits.js`. Only the output named `marks` carries Handles (a Variable's writer carries them on its `value`). A Frame's setting is `handles: on | off`. `dimension` gets a `marks` output that draws nothing, so it reaches a Frame like everything else.

## Considered Options

- **Keep Handle edges** (ADR 0008, 0027): explicit, but doubles the wiring and fails silently.
- **Handles hidden on the marks values**: a marks list is rebuilt, flattened and serialised by many components, and a Handle tucked onto it would be lost at the first one. Working the Handles out from the edges keeps the values plain.
- **Handle edges kept as a side channel for nodes without marks**: two ways to reach a Frame. An empty `marks` output on `dimension` gives one.
- **Only Frames marked editable show Handles**: safer, but every new Frame would need switching on before it could be edited.

## Consequences

- *Superseded by ADR 0034: Handles now leave function calls.* A function call is a cut-off point: Handles of a Function's body don't leave its calls. Crossing would be cheap, since a call already evaluates its body, but each placement would have to carry that call's own inputs to draw right, and dragging one would edit the body node every call shares. A per-call "show body Handles" switch can be added later.
- Existing Documents move over when they update to the new component versions: the update edit also removes their Handle edges, and undoing it restores them. Until then, a component version that still declares a `handle` port keeps working by its Handle edges and passes on only its own Handle, so nothing shows twice.
- A node reached through several marks paths shows a Handle at each, as in ADR 0027.
- Supersedes ADR 0008's explicit Handle edge and ADR 0027's `handle` inputs and outputs. The closures, placements, levels, pass-through and Entering a group stay.
