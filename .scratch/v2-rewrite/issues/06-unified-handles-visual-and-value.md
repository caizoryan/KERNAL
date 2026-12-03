# 06: Unified Visual Handles and Value Handles (editOutput)

**What to build:** Wire both visual marks-carried Handles (ADRs 0028, 0034) and first-class static Value Handles (`component.editOutput`) across `engine/`, `sdk/handles`, `sdk/lens`, and the Frame/Board UI. Visual handles flow along marks edges into Frames with nested group entry (double-click to enter, Escape to step up), group moves, and nudges; Value Handles route upstream edits through `edge.handles`-enabled wires while respecting `component.time` during Clock playback and merging multi-part edits cleanly.

**Blocked by:** 02: Engine tracer bullet — operations, 2-kind edges, expressions, and compiled evaluator, 05: Board, Inspector, unified Renderers, and @ui-sdk/web shell

**Status:** done

- [x] Components declare `handle` and/or `editOutput` as clean top-level exports without `Symbol.for` keys, legacy `handle` ports, or per-tick `editOutput` closure allocations
- [x] Visual Handles travel along marks edges into Frames, mount nested Placements inside Group/Frame transforms, support multi-node Group move and keyboard Nudge, and let viewers double-click into Groups and press Escape to step back up
- [x] Dragging a Handle or editing a downstream value routes edits upstream through `editOutput` lenses (including multi-part merging for pads/tracks and blocking edits on timed components while playing)
- [x] Board wires show the handle-mute toggle whenever their source exports `handle` or `editOutput`, defaulting to unmuted on marks wires and muted on data wires, and Inspector marks blocked inputs clearly

## Comments

Implementation is present across engine, SDK and Frame UI. A local Chrome check verified that two nested Function copies mount distinct Handles and a drag edits the shared body and moves both. Additional Chrome checks verified nested Group entry and Escape, Nudge, multi-node Group movement, and Handle muting. Engine tests cover enabled and muted Value Handles, timed edit blocking, and multi-part merging. Core pad, dimension, morph and snowflake now export Handles separately from pure outputs.
