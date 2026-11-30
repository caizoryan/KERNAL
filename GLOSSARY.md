# local-publisher

A browser-based node-graph tool, run in the cloud and on a person's own machine, that is both a graphics engine (one render-agnostic graphic language, many output formats) and a relational engine (components interoperating inside a constrained environment).

## Language

### The graph

**Document**:
The saved state of one graph: its nodes, edges and variables, and the component versions they use. Lives in the cloud, with a copy on the Local server of each Account that has opened it. Its name is a label that can change and need not be unique; it is known by an id.
_Avoid_: canvas, file, store, state

**Node**:
One instance of a component placed in a Document, with its own position and data. Its id is also its name: unique in the Document, renamable, and what people type to refer to it.
_Avoid_: block

**Edge**:
A directed connection from one node's output to another node's input.
_Avoid_: link, wire, connection

**Edge order**:
The order in which the edges into one input deliver their values: a collecting input gathers them in this order, and any other input takes the last. Each edge carries it as an `order` key compared only with the other edges into that input (ADR 0026); edges with the same key go by id, and an edge without one comes before those that have one.
_Avoid_: index, position

**Reference**:
An edge made by picking a source from the `@` search in an input's Inspector row, instead of drawing it. The Board marks its input with `@` and draws it, faintly, only while either end is selected. `@name` is a Variable; `@node.output` is a node's output, and a node is never referred to without its output. It is an edge in every other way, except that it outlives its source: deleting the source leaves it broken, and it works again once a node or Variable of that name exists.
_Avoid_: link, binding, expression (which is an Expression)

**Field Reference**:
A Reference to a node's field instead of an output, `#node.field`, picked from the `#` search in an input's Inspector row or typed in an Expression. It reads what the node received for that field (its own value when nothing feeds it), so a field the component doesn't output can still be shared: `#circle.x`. Stored as an edge `from: { node, field }`; broken, like any Reference, while the node or field is missing or the field's kind isn't the input's.
_Avoid_: data link, property reference

**Expression**:
A formula typed after `=` in an input's Inspector row, such as `=1+1` or `=@circle.x + 15`, whose value feeds the input as an edge's would. It combines numbers, text in quotes, colours, References and Field References, arithmetic and a few functions (ADR 0029), and fills number, string and colour inputs. Stored as an edge from its text, it is a Reference in every other way: the Board marks its input `=`, and it is broken, falling back to the node's own value, while any Reference in it is missing or its result can't fill the input.
_Avoid_: formula, computed field, binding

**Muted edge**:
An edge kept in the Document that evaluation treats as no connection: its input falls back to node data. Toggled by the dot near the edge's end on the Board.
_Avoid_: disabled, cut, bypassed

**Muted Handles**:
An edge with Muted Handles still carries its value, but it can't be used to edit upstream through that edge. For marks this also keeps their graphical Handles from reaching the Frame; Handles are on by default on marks edges and off by default on other edges.

**Component**:
A kind of node: the definition of its inputs, outputs, transform and appearance. Nodes are instances of components. Named `owner/name`, after the person who first made it; the name stays the same whoever later holds or changes it. A Document holds one version of each component its nodes use.
_Avoid_: block type, plugin

**Component version**:
One fixed state of a component's code, recording the version it came from and who made it, so a component's versions form a tree. Made from a Draft when a Document takes it; anyone holding a component in their Library can make one. A Document keeps the version it has until someone with edit chooses to update it to one that descends from it.
_Avoid_: revision, release, v4 (versions are named by who and when, not numbered)

**Draft**:
A component's files as they are now in one Library, freely written by its person and their agents. Never run by a Document; it becomes a Component version when a Document takes it. A file changed in two places while they were apart keeps both copies, side by side, for the person to resolve.
_Avoid_: working copy, unsaved changes, head

**Conflict copy**:
The Local server's text of a Draft file that was changed in both places while they were apart, saved beside the file as `<name>.conflict-local-<date>-<time>.<ext>`; the file itself keeps the cloud's text. The person is told, and resolves it by writing the file and removing the copy.

**Library**:
A person's collection of components and their versions, from which components are added to Documents. Holds the components they made and others' components they have added, which keep their `owner/name`.
_Avoid_: virtual file system, VFS, user library, workspace

**Core**:
The components that ship with the app, named `core/…`. Every Library includes them and every Account trusts them; a new release of the app may bring new versions of them.
_Avoid_: built-ins, stdlib, defaults

**Duplicate**:
Making a new component, owned by you, from another component's code. Unlike adding a component to a Library, the result is not the same component and never offers updates from the original.
_Avoid_: fork, copy (which could mean either)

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
A way a component offers to turn a direct manipulation into an edit, either on its own node or through inputs whose edges have Handles enabled. A Handle can have a graphical part, such as a circle's bounding box that travels with its marks into a Frame, but it can also work without drawing anything.
_Avoid_: controller, gizmo, bounding box (which is only one kind of Handle)

**Movable Handle**:
A Handle that can say how its node moves by a given offset, which lets it join a group move.

**Nested Handle**:
A Handle whose marks reach a Frame through a group or another Frame. The group (or Frame) passes it on with its own Handle, so it reaches the outer Frame inside it, drawn and dragged through the group's move, rotation and scale (its grips and dots keep their usual size). Groups nest, so a Handle can be several groups deep; one that reaches a Frame by several paths shows at each. Effects and repeats pass Handles straight through without becoming a level, so a Handle whose marks go through a glow stands where it would without the glow. Handles leave a function call too, one placement for each call, each reading its node's inputs as that call evaluated them; dragging one edits the body node every call shares (ADR 0034).
_Avoid_: child handle, inner handle, layer

**Entering a group**:
Double-clicking a selected group (or a Frame wired into this one) selects whichever of its Nested Handles' nodes is under the pointer, one level down. While something inside a group is selected, clicks pick among that group's Nested Handles first, then among the levels above; the Frame outlines each entered group faintly. Esc selects the group one level up, and clears the selection at the top. Nothing about it is stored: how deep a viewer is follows from the selection.
_Avoid_: drill down, deep select, layers

**Point editing**:
Changing a path's or polygon's shape by hand, in a path node or in a path, polygon or polyline element of an svg node: moving Anchors and Control points, adding a point on a segment and removing points, turning an Anchor between corner and smooth (paths only), selecting several points to move or remove together, and drawing new paths or closing and opening them with the pen. Double-clicking a path enters it; Esc steps back out. Nothing about it happens while the path's source is wired.
_Avoid_: vertex editing, node editing (a Node is something else)

**Anchor**:
A point a path passes through. A smooth Anchor's two Control points stay in line; a corner Anchor's move on their own or are absent.
_Avoid_: vertex, node

**Control point**:
A point that pulls a curve segment of a path toward it without the path passing through it.
_Avoid_: handle (a Handle is something else), tangent

**SVG element**:
One shape in an svg node's drawing (a path, rect, circle, line, polygon…). Once the svg node is entered, by double-clicking it as a group is entered, its elements can be selected, moved and deleted one by one; only paths, polygons and polylines go on into Point editing.
_Avoid_: layer, child, shape

**Group move**:
Dragging one selected node's Handle in a Frame moves every selected node whose movable Handle reaches that Frame, as one edit. Each moves as far as its Handles can edit; the rest stays put. Resizing is never grouped. ⇧ keeps it horizontal or vertical.
_Avoid_: multi-drag, group drag (a group is a mark)

**Nudge**:
In normal mode, an arrow key moves every selected node with a movable Handle in any Frame by one point (ten with ⇧), as a group move does; a run of presses is one edit. Arrows do nothing of the kind in view mode.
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
Every transaction ever applied to a Document, each with its author. Copies of a Document made apart (locally and in the cloud) merge their Logs; no server decides one order.
_Avoid_: history, journal

**Undo**:
Reverting your Account's most recent not-yet-undone transaction, by time, from any of your tabs, agents or Local server, as a new transaction. A field someone else has changed since keeps their value.
_Avoid_: rollback, revert

**Log position**:
A point in the Log, and the Document as it was there, rebuilt by the server from the Document's copy (ADR 0035). The History slider moves through Log positions; looking at one leaves the Board read-only and never moves another Viewer's Board.
_Avoid_: snapshot (which is storage), revision, checkpoint

**Restore**:
Making the Document, or one node, as it was at a Log position, by applying the difference as one new transaction. It never rewinds the Log, so it can be undone. Restoring the whole Document brings back the component versions it used then; restoring one node keeps the current ones.
_Avoid_: revert, rollback

**Branch**:
A Document made from another at a Log position, sharing its Log up to there, and recording which Document and position it came from. It has its own name, Owner and sharing, can be branched itself (so Branches form a tree), and can be merged into the Document it came from, or updated from it, after a preview.
_Avoid_: fork, copy, Duplicate (which is for components and shares no history)

**Named version**:
A Log position given a name, kept in the Document, and marked on the History slider.
_Avoid_: tag, checkpoint, snapshot

### Accounts and sharing

**Account**:
A person's identity in the cloud, with a username that never changes (and is never `core`). Owns a Library and Documents, and holds Roles on Documents others share with it.
_Avoid_: user (in prose), profile, login

**Owner**:
The one Account a Document belongs to. Only the Owner can set link access, remove people, change their Roles, hand the Document to someone with edit, or delete it.
_Avoid_: creator, admin

**Role**:
What an Account may do with a Document it does not own: **view** or **edit**. Anyone with edit may give another Account view or edit; each Role records who gave it.
_Avoid_: viewer, editor (a Viewer is a connected client), permission, access level

**Link access**:
What anyone holding a Document's link may do: off, view, or edit. Editing through a link needs a signed-in Account; without one, an edit link gives view. Access gained through a link lasts only while link access allows it, and never extends to API keys.
_Avoid_: public, anyone-with-link, share link

**API key**:
What lets an agent, or a Local server, act as an Account in the cloud. It can create Documents, read and edit what the Account can, and work in its Library, but never manage: no sharing, link access, Trust, keys or deleting Documents.
_Avoid_: token, secret, agent account

**Trust**:
An Account's standing agreement to run component versions made by another Account, in any Document. Follows who made each version, not the `owner/` in a component's name. Versions you made always run; a version by someone you do not trust is not run until you agree. Someone signed out is asked every time, and their answer lasts only for that tab.
_Avoid_: allow, approve, permission

**Local server**:
The server running on a person's own machine: an offline copy of their Account's Documents and Library, plus any Document shared with them that they have opened, kept in sync with the cloud through an API key. It can do only what an API key can: sharing, link access and Trust are managed in the cloud.
_Avoid_: desktop app, offline mode, local instance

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

**Run**:
A slice of a text node's text with its own style: weight, italic, fill, font family, font size or leading, holding only what differs from the node, whose fields stay the defaults (ADR 0031). A text node's `runs` concatenate to its `text`. Ignored while `text` is wired.
_Avoid_: span, mark (which is a Mark), style range

**Text editing**:
Editing a text node's text in place on a Frame: double-click it while selected (or press Enter), Esc or click outside to leave. The Frame's own render is the text, with a caret and selection drawn over it, so it looks exactly like what renders and exports. While editing, the Inspector's typography rows style the selected range. Typing is live; leaving makes one Transaction. Not available while `text` is wired (ADR 0030).
_Avoid_: text mode, inline edit

**Group**:
A mark that contains other marks and applies a common transform to them.

**Renderer**:
Something that turns marks into a specific output: canvas, SVG, PDF, PNG, MP4 and so on.
_Avoid_: exporter, backend

**Frame**:
A node that displays the marks it receives, rendered live through a chosen renderer. A Frame showing marks that carry Handles is editable, unless its Handles are switched off: clicking a node's marks in it selects that node (the outermost group, when they are nested; see Entering a group) and activates its Handles; ⇧-clicking toggles it while retaining selected Edges and Ties, and dragging any selected node makes a group move. Handles never enter what a Frame draws or exports; like a group, it passes the Handles that reach it on with its marks, through its own Handle, a box over its page that resizes it but never moves.
_Avoid_: canvas (node), preview, pdfCanvas. Say "video frame" for one image of an animation.

### Viewing

**Board**:
The infinite, pannable, zoomable workspace on which a viewer sees and arranges a Document's nodes.
_Avoid_: canvas, workspace, stage

**Container**:
A node, of a component that names the input dropped nodes are wired into, drawn on the Board as a box holding other nodes, its members, which move with it. A node is a member of at most one Container, and Containers nest. Being a member and being wired into the Container are separate: dropping a node in does both, but a member may stay unwired and a node outside may still be wired in. The only way nodes are grouped on the Board.
_Avoid_: cluster (the box-only grouping it replaced), grouping, parent

**Stub**:
How the Board draws an edge from a member into its own Container's drop input: a short line off the member's output that ends there, instead of a wire to the Container's port.
_Avoid_: tail, short wire, implicit edge

**Tie**:
A point on the Board that one or more edges are drawn through, side by side, so a tangle of edges reads as a tidy bundle. An edge may pass through several ties in turn. Part of the Document; changes nothing about evaluation.
_Avoid_: wire tie, zip tie, reroute, dot, junction, control point

**Viewer**:
One connected client looking at a Document: a browser tab or an agent.

**Command**:
One thing a viewer can do to the Board or Document by name: **Add** a component, or run an **Action** (connect, group, spotlight…). An Action may be on offer only for some selections. Every way of reaching commands draws on the one list, so they never disagree about what a command does or when it is on offer.
_Avoid_: action (for the whole list; an Action is one kind), shortcut, menu item

**Radial menu**:
Commands laid out around the pointer, opened by holding right-click or Q: move toward one and release to run it. Each level is a **Ring**; a wedge such as Marks opens its own Ring, and Rings may hold Rings. Opened with right-click on something outside the selection, it selects that thing first; with Q, it never changes the selection. An Action not on offer for the selection can't be picked. Which Commands sit in which Ring is set per Account, starting from a default that ships with the app; Components never choose their Ring.
_Avoid_: pie menu, wheel, marking menu, context menu, submenu (say Ring)

**Inspector**:
The hideable panel beside the Board showing a row for every input of the selected nodes: a Control for each field, and for inputs without a field only where they come from. With several selected, each field appears once with one row per distinct value; editing a row changes every node holding that value. An input fed by an edge, drawn or a Reference, shows where it comes from as `@node.output` or `@variable`; one fed by an Expression shows its text, `=…`, edited in place.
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
