# local-publisher

A local, browser-based node-graph tool that is both a graphics engine (one render-agnostic graphic language, many output formats) and a relational engine (components interoperating inside a constrained environment).

## Language

### The graph

**Document**:
The saved, authoritative state of one graph: its nodes, edges and variables. Lives on the server.
_Avoid_: canvas, file, store, state

**Node**:
One instance of a component placed in a Document, with its own position and data.
_Avoid_: block

**Edge**:
A directed connection from one node's output to another node's input.
_Avoid_: link, wire, connection

**Component**:
A kind of node: the definition of its inputs, outputs, transform and appearance, shared by every Document. Nodes are instances of components.
_Avoid_: block type, plugin

**Schema**:
A component's declaration of its node data's fields and their kinds (number with range, string, point, colour...), from which the environment builds the node's controls.
_Avoid_: props, params

**Control**:
A UI piece on a node that shows node data and emits edits; it never reads or writes state any other way. Generated from the schema, or supplied by a component for special interactions (e.g. a fold line editor).
_Avoid_: widget, render, input (which means an edge-fed value)

**Node data**:
Every setting a node holds (values, key names, fold lines), set only by edits. The only place a node keeps state.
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
A named, wireless connection: every node reading a variable receives what the node writing it receives, as if joined by an edge.
_Avoid_: global, send/receive, channel

**Function**:
A named subgraph that evaluation can run many times, each run with its own inputs, returning what its return node receives.
_Avoid_: macro, subroutine, compiled function

**Clock**:
The single animation-frame loop, and the current time it provides as an input to any node. Live playback advances it in real time; renderers like MP4 step it to exact times.
_Avoid_: rAF loop, ticker, timeline, frame loop

### Graphics

**Mark**:
One graphic primitive and its properties (circle, rect, line, text, image), described independently of how it will be drawn.
_Avoid_: draw op, shape, drawable

**Point**:
The one unit of mark coordinates and sizes: 1/72 inch. Shown as one CSS pixel at 100% zoom; exports convert via a DPI.
_Avoid_: px, unit

**Group**:
A mark that contains other marks and applies a common transform to them.

**Renderer**:
Something that turns marks into a specific output: canvas, SVG, PDF, PNG, MP4 and so on.
_Avoid_: exporter, backend

**Frame**:
A node that displays the marks it receives, rendered live through a chosen renderer.
_Avoid_: canvas (node), preview, pdfCanvas. Say "video frame" for one image of an animation.

### Viewing

**Board**:
The infinite, pannable, zoomable workspace on which a viewer sees and arranges a Document's nodes.
_Avoid_: canvas, workspace, stage

**Cluster**:
A labelled set of nodes grouped on the Board, drawn as a box around them and selected and moved together. Part of the Document (`clusters`); a node is in at most one cluster.
_Avoid_: group (which is a mark), frame

**Viewer**:
One connected client looking at a Document: a browser tab, the headless client, or an agent.

**View state**:
How a viewer is looking at a Document (pan, zoom, selection, open panels), as opposed to what the Document contains. Never undoable.
_Avoid_: UI state, ephemeral state

### Continuity with the old app

**Reference document**:
A Document migrated from the old app, paired with the marks the old app produced for it; the new app must produce the same marks.
_Avoid_: fixture, golden, test file
