# local-publisher

A local, browser-based node-graph tool that is both a graphics engine (one render-agnostic graphic language, many output formats) and a relational engine (components interoperating inside a constrained environment).

## Language

### The graph

**Document**:
The saved, authoritative state of one graph: its nodes, edges and variables. Lives on the server.
_Avoid_: canvas, file, store, state

**Node**:
One instance of a component placed in a Document, with its own position and data. Its id is also its name: unique in the Document, renamable, and what people type to refer to it.
_Avoid_: block

**Edge**:
A directed connection from one node's output to another node's input.
_Avoid_: link, wire, connection

**Reference**:
An edge made by picking a source from the `@` search in an input's Inspector row, instead of drawing it. The Board marks its input with `@` and draws it, faintly, only while either end is selected. `@name` is a Variable; `@node.output` is a node's output, and a node is never referred to without its output. It is an edge in every other way, except that it outlives its source: deleting the source leaves it broken, and it works again once a node or Variable of that name exists.
_Avoid_: link, binding, expression

**Muted edge**:
An edge kept in the Document that evaluation treats as no connection: its input falls back to node data. Toggled by the dot near the edge's end on the Board.
_Avoid_: disabled, cut, bypassed

**Component**:
A kind of node: the definition of its inputs, outputs, transform and appearance, shared by every Document. Nodes are instances of components.
_Avoid_: block type, plugin

**Schema**:
A component's declaration of its node data's fields and their kinds (number with range, string, point, colour...), from which the environment builds the node's controls.
_Avoid_: props, params

**Control**:
A UI piece that shows one field of node data and emits edits; it never reads or writes state any other way. Generated from the field's kind in the schema.
_Avoid_: widget, render, input (which means an edge-fed value)

**Display**:
UI a component exports to show on its node's body, for interactions that belong on the node itself (a slider, a fold line editor, a Frame's picture, ghost's paper editor). Like a Control it emits edits and never writes state any other way; it may also show the node's evaluated outputs.
_Avoid_: renderer (which turns marks into an output), view, face

**Handle**:
A UI piece a component offers for editing its node's data directly on the Board (e.g. a circle's bounding box), wired by an edge into a Frame, which shows it over the node's marks while the node is selected. Like a Control it emits edits and never writes state any other way; it leaves alone any field fed by an edge. A Handle may be **movable**: able to say how its node moves by a given offset, which is what lets it join a group move.
_Avoid_: controller, gizmo, bounding box (which is only one kind of Handle)

**Group move**:
Dragging one selected node's Handle in a Frame moves every selected node whose movable Handle is wired into that Frame, as one edit. Each moves as far as its unwired fields allow; the rest stay put. Resizing is never grouped. ⇧ keeps it horizontal or vertical.
_Avoid_: multi-drag, group drag (a group is a mark)

**Nudge**:
In normal mode, an arrow key moves every selected node with a movable Handle wired into any Frame by one point (ten with ⇧), as a group move does; a run of presses is one edit. Arrows do nothing of the kind in view mode.
_Avoid_: step, arrow-move

**Node data**:
Every setting a node holds (values, fold lines, keyframes), set only by edits. The only place a node keeps state.
_Avoid_: internal data, `_data`, props

**Operation**:
One primitive change to a Document (set, insert, remove at a path).
_Avoid_: op, mutation, action

**Transaction**:
A named group of operations that apply to a Document together or not at all, e.g. "move node".
_Avoid_: batch, change, commit

**Log**:
The append-only, server-ordered sequence of every transaction applied to a Document.
_Avoid_: history, journal

**Undo**:
Reverting the most recent not-yet-undone transaction in the Log, whoever made it, by appending its inverse as a new transaction.
_Avoid_: rollback, revert

### Evaluation

**Transform**:
A component's pure function from resolved inputs and node data to outputs.

**Evaluation**:
Computing every node's outputs from the Document by resolving inputs along edges and running transforms. Derived, never part of the Document.
_Avoid_: flow, run, execution

**Variable**:
A named, wireless connection carrying one value: every node reading a variable receives the value the node writing it receives, as if joined by an edge. `@name` refers to it from any field.
_Avoid_: global, send/receive, channel

**Function**:
A named subgraph that evaluation can run many times, each run with its own inputs, returning what its return node receives.
_Avoid_: macro, subroutine, compiled function

**Resource**:
Something a node needs to outlive one evaluation (a canvas, a GL context), asked for through the Transform's context and owned by the evaluator, which disposes it when the node is removed or changes component. Never part of the Document.
_Avoid_: cache, state (a node's only state is its node data)

**Clock**:
The single animation-frame loop, and the current time it provides as an input to any node. Live playback advances it in real time; renderers like MP4 step it to exact times.
_Avoid_: rAF loop, ticker, timeline, frame loop

**Keyframe**:
A value a track reaches at a time, and the easing it travels by to the next one.
_Avoid_: key (in prose), waypoint

**Track**:
A named list of keyframes in a keyframes node; its value at the Clock's time is the node's output of that name.
_Avoid_: channel (a variable is a wireless connection), curve, lane

### Graphics

**Mark**:
One graphic primitive and its properties (circle, rect, line, polygon, text, image), described independently of how it will be rendered.
_Avoid_: shape

**Bitmap**:
Pixels a node makes and keeps in browser memory (a canvas or image bitmap it owns), referenced by an image mark's `source`. Drawn directly by the canvas renderer, turned into bytes only when exported, and shown to agents as a descriptor, never as data.
_Avoid_: texture, blob, data URL (which is only how an export carries one)

**Point**:
The one unit of mark coordinates and sizes: 1/72 inch. Shown as one CSS pixel at 100% zoom; exports convert via a DPI.
_Avoid_: px, unit

**Group**:
A mark that contains other marks and applies a common transform to them.

**Renderer**:
Something that turns marks into a specific output: canvas, SVG, PDF, PNG, MP4 and so on.
_Avoid_: exporter, backend

**Frame**:
A node that displays the marks it receives, rendered live through a chosen renderer. A Frame with Handles wired in is editable: clicking a node's marks in it selects that node and activates its Handles; ⇧-clicking toggles it while retaining selected Edges and Ties, and dragging any selected node makes a group move. Handles are never part of what a Frame outputs or exports.
_Avoid_: canvas (node), preview, pdfCanvas. Say "video frame" for one image of an animation.

### Viewing

**Board**:
The infinite, pannable, zoomable workspace on which a viewer sees and arranges a Document's nodes.
_Avoid_: canvas, workspace, stage

**Cluster**:
A labelled set of nodes grouped on the Board, shown as a box around them and selected and moved together. Part of the Document (`clusters`); a node is in at most one cluster.
_Avoid_: group (which is a mark), frame

**Tie**:
A point on the Board that one or more edges are drawn through, side by side, so a tangle of edges reads as a tidy bundle. An edge may pass through several ties in turn. Part of the Document; changes nothing about evaluation.
_Avoid_: wire tie, zip tie, reroute, dot, junction, control point

**Viewer**:
One connected client looking at a Document: a browser tab, the headless client, or an agent.

**Inspector**:
The hideable panel beside the Board showing a row for every input of the selected nodes: a Control for each field, and for inputs without a field only where they come from. With several selected, each field appears once with one row per distinct value; editing a row changes every node holding that value. An input fed by an edge, drawn or a Reference, shows where it comes from as `@node.output` or `@variable`.
_Avoid_: properties panel, sidebar

**View state**:
How a viewer is looking at a Document (pan, zoom, selection, open panels), as opposed to what the Document contains. Never undoable.
_Avoid_: UI state, ephemeral state

**Mode**:
Part of View state: **normal** (editing, S), **view** (V) or **tune** (T). In view mode the arrows move the view grid's cursor the way they point: → / ← the view level (less / more), ↓ / ↑ the Focus (narrower / wider). In tune mode only Frames and pinned nodes show, at their saved places, and the Outline lists what feeds the Spotlight Frame; the view level and Focus are set aside until the mode is left. Esc leaves view or tune mode and keeps the selection. Editing still works in every mode.
_Avoid_: tool, state

**Outline**:
The panel on the left in tune mode with a row for every node that feeds the Spotlight Frame: whatever evaluation reads to make its picture, through edges, References, Variables and called Functions, but not through muted edges. Rows sit in foldable groups (by Component, or by steps from the Frame) in a chosen order (name, tunable fields, or nearness to the Frame); clicking a row selects its node, ⇧- or ⌘-clicking toggles it while retaining selected Edges and Ties, and clicking a group's name selects every node in it. A node with a Display shows it under its row.
_Avoid_: sidebar, layers, tree, node list

**Spotlight**:
Part of View state: at most one Frame, the one a viewer is working on. Outside tune mode its picture is shown behind the Board, pinned to the window rather than panning or zooming with it: 35 pixels in from the window's top left, at its own size, or shrunk to fit the window when larger. It is locked unless unlocked: locked, clicks pass through it to the Board; unlocked, its Handles work as in the Frame. In tune mode the picture is not drawn; clicking a Frame makes it the Spotlight, and the Outline lists what feeds it.
_Avoid_: backdrop, projection, background frame, active frame

**Focus**:
Part of View state: which nodes show, judged by how they connect to the selection. From widest to narrowest: all, linked (connected directly or not), neighbours (connected directly), selected. Connections count both ways, upstream and downstream. It stays on after leaving view mode until ⌘⌥⇧⏎ resets it. With nothing selected everything shows, and pinned nodes always show.
_Avoid_: filter, isolate
