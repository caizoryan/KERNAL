# Spec: local-publisher rewrite

Status: ready-for-agent

Read first: `GLOSSARY.md`, `docs/principles.md`, `docs/adr/0001`–`0007`. This spec uses the glossary's vocabulary throughout.

## Problem Statement

I have a browser-based node-graph tool (in `old/`) that I use to make generative graphics and printed matter: folds, booklets, impositions, ghost layouts. Its logic and look are worth keeping, but the foundation is broken and hard to build on:

- The server doesn't start, and its file API allows path traversal.
- Undo is broken: drags aren't undoable, batches undo in the wrong order, multi-removes lose data.
- Evaluation writes derived values into the saved Document, which forced a second `_data` slot as a workaround.
- Values flow by re-entering the store with no ordering, so cycles overflow the stack and debounces race.
- Every component manages its own state, subscriptions and DOM, so components are large, and adding one means rediscovering how state works.
- Variables and functions are implemented as tricks against a global store, and functions are lost on save.
- Every canvas node runs its own permanent animation loop.
- The codebase is hard to traverse: duplicated drag logic, archive files, a self-described "total mess" main script, and about 280k lines of vendored p5/q5.
- There's no way for an agent to take part: it can't see the graph, edit it, or watch results, and adding a component needs a human.

## Solution

A ground-up rewrite that keeps the old app's logic and visual language, but repositions it as two things:

- **A graphics engine:** components output marks, a renderer-agnostic graphic language in points, drawn by a Canvas renderer and an SVG renderer.
- **A relational engine:** components interoperate inside a constrained environment that already decides how state is held, how values flow, how edits happen and how controls appear. A component is a schema, a pure transform, and rarely a custom control.

The server holds each Document as an append-only Log of named transactions plus a snapshot, and it is the source of truth. Browsers connect over a websocket, evaluate the Document locally, and show it on a Board. An agent connects through MCP: it reads the Document, the Log, view state, outputs and screenshots, and edits through the same transactions a browser sends. When I'm watching, I see its edits land live. An agent can write a new component file, and a browser reload makes it available.

The old documents are migrated once and become reference documents. Each one is paired with the marks the old app produced, and the new app must produce the same marks.

## User Stories

### Documents and the server

1. As the user, I want to start the server with one command, so that I can open the tool without setting anything up.
2. As the user, I want each Document to have its own URL, so that switching between Documents is just navigation.
3. As the user, I want opening a Document to replace what I'm looking at, never merge into it, so that Documents never contaminate each other.
4. As the user, I want to create a new, empty Document, so that I can start fresh work.
5. As the user, I want to list the Documents the server holds, so that I can find my work.
6. As the user, I want every change to be saved to the Log as soon as it's applied, so that a crash never loses work.
7. As the user, I want a readable snapshot of each Document on disk, so that I can see what a Document contains without the app.
8. As the user, I want the snapshot written on an interval and whenever I ask, so that the disk stays current without being rewritten on every edit.
9. As the user, I want the server to restore a Document from its snapshot plus any later Log entries after a restart, so that nothing between snapshots is lost.
10. As the user, I want undo to keep working after a server restart, so that history isn't tied to one session.
11. As the user, I want the server to serve only the app, components and Documents, so that it can't read arbitrary files on my machine.

### Editing and undo

12. As the user, I want every edit I make to be a named transaction, so that the Log reads as a list of meaningful actions.
13. As the user, I want my own edits to show immediately in my tab, so that dragging and typing feel instant.
14. As the user, I want the server's order to win when edits collide, so that every viewer ends up with the same Document.
15. As the user, I want a whole drag to be one transaction, so that one undo reverts the whole drag.
16. As the user, I want a multi-node operation (group move, paste, delete with its edges) to be one transaction, so that it applies, and undoes, all at once.
17. As the user, I want ⌘Z to undo the most recent not-yet-undone transaction in the Log, so that undo is predictable.
18. As the user, I want undo to append an inverse transaction rather than erase history, so that the Log never loses information.
19. As the user, I want redo, so that I can recover from an accidental undo.
20. As the user, I want a transaction that fails to apply to change nothing, so that a Document is never left half-edited.
21. As the user, I want to see which edits came from an agent, so that I know what changed and who changed it.

### The Board and view state

22. As the user, I want an infinite Board I can pan and zoom, so that I can lay out large graphs.
23. As the user, I want to add a node from any available component, so that I can build graphs.
24. As the user, I want to drag nodes around the Board, and have their positions saved in the Document, so that layout is part of the work.
25. As the user, I want to connect a node's output to another node's input by drawing an edge, so that values flow between them.
26. As the user, I want to delete nodes and edges, so that I can clean up.
27. As the user, I want to select several nodes and move, copy, paste or delete them together, so that I can work on clusters.
28. As the user, I want to group nodes on the Board, so that I can organise large graphs.
29. As the user, I want my pan, zoom, selection and open panels kept as view state, separate from the Document, so that looking around never creates undo steps.
30. As the user, I want my view state kept by the server, so that an agent can see what I'm looking at and my view survives a reload.
31. As the user, I want the editor to keep the old visual language (blue `#68A0D4`, red `#D46883`, `font.otf`, connector arrows, node style), so that the tool still feels like mine.

### Components, schemas and controls

32. As the user, I want each node to show controls generated from its component's schema (number with range, string, point, colour…), so that components don't each reinvent their UI.
33. As the user, I want changing a control to send a transaction, so that every control edit is undoable and visible to agents.
34. As the user, I want special components like the fold line editor and `slider2D` to provide a custom control, so that rich interactions are still possible.
35. As the user, I want custom controls to be reusable for any schema field of the same kind, so that once a point control exists, every point field can use it.
36. As a component author, I want a component to be a schema, inputs, outputs and a pure transform, so that writing one takes minutes.
37. As a component author, I want node data to be the only state a node has, so that I never have to think about where state lives.
38. As a component author, I want the environment to resolve my inputs (typed slots, collect slots in edge order, `ANY`, `COLLECTS`), so that I just receive values.
39. As a component author, I want to write components as plain ES module files in a components folder, so that I need no build tools.
40. As a component author, I want a browser reload to pick up new or changed component files, so that I see my work immediately.
41. As a component author, I want a component that fails to load to show as an error on its nodes, so that one bad file doesn't take the app down.

### Evaluation

42. As the user, I want changing a value to re-evaluate only the nodes downstream of it, so that large graphs stay responsive.
43. As the user, I want evaluation to run in topological order once per tick, so that each node sees consistent inputs.
44. As the user, I want a cycle to mark the nodes involved as errored instead of crashing, so that a wiring mistake is recoverable.
45. As the user, I want a node whose transform throws to show its error while the rest of the graph keeps working, so that one broken node never breaks the graph.
46. As the user, I want downstream nodes of an errored node to see "no value" and fall back to their defaults, so that the graph stays usable.
47. As the user, I want variables (a named writer, and readers anywhere on the Board) to behave exactly like edges, so that wireless connections are reliable.
48. As the user, I want functions (a named subgraph up to a return node) to be callable many times with different inputs, so that I can reuse a layout or fold with new parameters.
49. As the user, I want functions to survive save and reload, so that my reusable subgraphs aren't lost.
50. As the user, I want evaluated values never to be written into the Document, so that the saved Document only holds what I set.
51. As the user, I want evaluation to be deterministic, so that two tabs, or the headless client, show the same result for the same Document.

### Graphics: marks, frames, renderers, clock

52. As the user, I want components to output marks (circle, rect, line, text, image, group), so that one description renders anywhere.
53. As the user, I want mark coordinates in points, so that print sizes mean something.
54. As the user, I want a Frame node that displays the marks it receives, so that I can see output live on the Board.
55. As the user, I want to choose whether a Frame renders through Canvas or SVG, so that I can check both.
56. As the user, I want to export a Frame as SVG, so that I can use the output elsewhere.
57. As the user, I want to export a Frame as PNG or JPEG at a chosen DPI, so that I get raster output at print resolution.
58. As the user, I want a single clock to provide the current time as an input to any node, so that I can animate marks with pure transforms.
59. As the user, I want to play, pause and scrub the clock, so that I can inspect animation.
60. As a component author, I want to hand the clock a function for per-frame drawing or simulation work, so that I never start my own animation loop.
61. As the user, I want Frames to redraw only when their marks change or the clock advances, so that idle Documents cost nothing.

### Agents

62. As an agent, I want to read a Document (nodes, edges, variables, functions) by name, so that I understand what's there.
63. As an agent, I want to read the recent Log with authors and transaction names, so that I know what just happened.
64. As an agent, I want to read a viewer's view state, so that I know what the user is looking at.
65. As an agent, I want to list available components with their schemas, inputs and outputs, so that I can build graphs correctly.
66. As an agent, I want to read a node's evaluated outputs or error, so that I can check my work and debug components.
67. As an agent, I want screenshots of a viewer's view or of a single Frame, so that I can see the visual result.
68. As an agent, I want outputs and screenshots to come from the user's open browser when there is one, so that I see what the user sees.
69. As an agent, I want the server to launch a headless browser client when no browser is open, so that I can always get outputs and screenshots.
70. As an agent, I want to apply a named transaction, so that I edit exactly the way a browser does.
71. As an agent, I want to undo, so that I can back out of a mistake.
72. As an agent, I want to tell connected browsers to reload components after I write a component file, so that the new component is available immediately.
73. As the user, I want to watch an agent's edits land live on my Board, so that the agent and I can work together.

### Migration and reference documents

74. As the user, I want a one-time migration that converts each old document into the new format (nodes keyed by id, one node data slot, evaluated values stripped, `canvas` and `pdfCanvas` becoming Frame), so that my old work opens in the new app.
75. As the user, I want the marks the old app produced for each kept document captured once, so that the old logic has a precise record.
76. As the user, I want each migrated document paired with its captured marks as a reference document, so that the rewrite is checked rather than trusted.
77. As the user, I want to leave dead-end drafts (such as `ghost-fucked`, `ghost-attempt`) out of the reference set, so that only meaningful work is a target.
78. As the user, I want every component a reference document uses to be ported, so that no reference document has a missing piece.
79. As the user, I want unused old components dropped, so that the new repo carries no dead code.
80. As the user, I want screenshots and colour/font tokens of the old Board captured once, so that the editor's visual language has a reference.

### Repo quality

81. As a reader (human or agent), I want the repo to be easy to traverse by file names, so that I can find where anything happens.
82. As a reader, I want no build step anywhere, so that the code I read is the code that runs.
83. As a reader, I want the server and client to have few, purposeful dependencies, so that there's little to understand.

## Implementation Decisions

**Architecture (ADR 0001, 0002, 0003)**
- There are two halves. The server owns Documents, Logs and view state. The browser client owns evaluation and rendering. Evaluated values never travel to the server as truth.
- Clients and agents edit only by sending transactions. The server applies them in arrival order, appends them to the Log, and broadcasts them to every viewer of that Document. Clients apply their own transactions optimistically, and the server order wins.
- Keeping a later CRDT (e.g. Automerge) possible depends on one rule: nothing but the transaction path writes to Document storage.

**Document model**
- A Document holds nodes keyed by id, edges keyed by id, and variables and functions as defined in the glossary. Each node has a component id, a position and size on the Board, and node data. There is no `_data` and there are no derived values.
- A Function is stored as a name plus its subgraph (references to nodes in the Document), never as a compiled function.

**Transactions and the Log**
- An operation is set, insert or remove at a path in the Document. A transaction is a name, an author (a user tab or an agent), and an ordered list of operations.
- Applying a transaction is all-or-nothing. If any operation fails, nothing is applied and nothing is logged.
- When a transaction is applied, its inverse operations are captured. Undo appends a new transaction made of the inverse operations, in reverse order, of the most recent not-yet-undone transaction, whoever authored it. Redo re-applies the most recent undone transaction the same way.
- Gestures (drags, slider moves) show live locally and send one transaction when the gesture ends.

**Document service (server, seam 2)**
- Interface: open a Document by name (loading snapshot plus later log entries), apply a transaction, undo, redo, read the current Document, read the Log, write a snapshot now, list Documents, create a Document.
- Storage, per Document folder inside a documents folder: an append-only one-transaction-per-line log, written on every apply, and a JSON snapshot that records the last log position it includes, written on an interval and on request (ADR 0007).
- Logs are kept in memory only for open Documents.

**Websocket protocol**
- Each Document has its own channel. A client subscribes to one Document and receives the current Document plus every subsequent transaction.
- A client sends transactions and view-state updates.
- The server can tell clients to reload components, and can ask a client for a node's outputs or a screenshot.

**View state (ADR 0002)**
- The server keeps view state per viewer and Document: pan, zoom, selection, open panels and per-node view settings (such as a fold's zoom). It's never in the Document, never logged, and never undoable.

**Component contract**
- A component is a plain ES module exporting:
  - an id
  - a schema for node data (fields with kinds and defaults; kinds include number with range, string, point, colour)
  - input declarations (typed slots, collect slots, or the `ANY` / `COLLECTS` modes)
  - output declarations
  - a pure transform from resolved inputs and node data (and the clock's time when it asks for it) to outputs
  - optionally, custom controls per schema field kind
- A control receives node data and emits edits, which become transactions. It has no other access to state.
- Component files live in one components folder, discovered by the server and loaded by the client at startup. A file that fails to load marks its nodes as errored.
- Port the components used by reference documents (about 38). Variables and functions become thin components over evaluation concepts. `canvas`, `pdfCanvas` and `canvasCollector` map onto Frame. Drop `sub`, `quad`, `grid`, `physariumCanvas` and `lineEditor`.

**Evaluation (seam 1)**
- A DOM-free module. Given a Document, the loaded components and the current time, it produces per-node outputs, marks and errors.
- In the browser it runs incrementally: when the Document changes or the clock advances, it marks the dirty nodes downstream, coalesces them into one tick, sorts them topologically, resolves inputs, runs transforms and notifies Frames.
- Input resolution keeps the old semantics: typed slots take the last matching value or the schema default, collect slots accumulate in edge order, `ANY` merges, and `COLLECTS` groups by key.
- Variables are treated as implicit edges from writer to readers. A Function is evaluated as a nested evaluation of its subgraph per call, with its own inputs, returning what its return node receives.
- A cycle, a throwing transform, or a missing or broken component marks only the affected nodes as errored. Their downstream nodes see "no value".

**Graphics**
- A mark is a type plus properties, in points. A group mark contains marks and applies a transform to them.
- The Canvas renderer draws marks through the native Canvas 2D API and exports PNG/JPEG with a DPI scale. The SVG renderer is a small hand-written module. There is no p5, q5 or PDF (ADR 0006).
- A Frame node takes marks as input and renders them on the Board through the renderer chosen in its node data.

**Clock (ADR 0005)**
- The app has one animation-frame loop. It provides time as an input for nodes that declare it, runs the per-frame functions components hand it, and drives Frame redraws only when needed.
- It can play, pause and scrub. It can also be stepped to exact times, which is the groundwork for later MP4 export.

**Client stack (ADR 0004)**
- No build step. Solid's signals and DOM runtime are vendored as static ES modules. DOM is written with `solid-js/h`. There is no JSX, no TypeScript and no bundler.
- Visual language comes from one design-tokens CSS file captured from the old Board.

**Server stack**
- Node, with built-in `http` serving only the app, the vendored libraries, components and the document API.
- Dependencies are limited to `ws`, `@modelcontextprotocol/sdk` and Playwright, with no Express.

**MCP server**
- Built into the server process. Tools: get document, get log, get view state, list components, get outputs (node), screenshot (view or Frame), apply transaction, undo, reload components.
- Each tool takes a Document name. Outputs and screenshots go to a connected browser client first, otherwise to a headless browser the server launches.
- Writing component files happens directly on disk, not through MCP.

**Migration**
- A one-time script converts old documents into new Document folders. It also captures, by running the old app once, the marks each kept document produces. Its output becomes the reference documents. After migration, the old format is never read again.
- `old/` stays gitignored and read-only.

## Testing Decisions

- **What makes a good test:** it exercises external behaviour through one of the two seams and asserts on observable results: marks, outputs, errors, Document state, Log entries, files on disk. It never asserts on internal structure (dirty sets, adjacency maps, signal graphs), so internals can be refactored freely. Tests stay minimal (principle 10).
- **Seam 1, Evaluation (pure, run under Node):**
  - Reference documents: each migrated Document evaluated at a fixed time must produce marks equal to its captured old marks. This is the main proof that the logic survived.
  - Small hand-built Documents cover evaluation semantics: typed vs collect vs `ANY`/`COLLECTS` resolution and edge order, variables as implicit edges, functions with different inputs, cycles flagged without crashing, a throwing transform contained to its node, missing components, and time as an input.
- **Seam 2, Document service (in-process, temporary folder):**
  - transactions apply all-or-nothing
  - arrival order is preserved
  - undo appends the inverse of the latest not-yet-undone transaction, and redo works
  - multi-operation transactions undo correctly, including multi-remove
  - the log is appended per transaction, and the snapshot is written on an interval and on request
  - restart restores the snapshot plus later log entries, and undo still works after a restart
  - Documents are isolated from each other
  - names that try to escape the documents folder are rejected
- **Not tested directly:** the Board UI, controls, Renderers' pixels, the websocket and MCP adapters, and the headless browser. They are thin layers over the seams. Renderers are trusted through marks, and the visual language is checked by eye against the captured old screenshots.
- **Prior art:** none. The old repo has no tests. Use Node's built-in test runner, so there's no test framework dependency and no build step.

## Out of Scope

- PDF and MP4 rendering and export. Points and the steppable clock are the groundwork for both.
- CRDT / Automerge and offline or multi-machine editing (ADR 0003 keeps the door open).
- Per-author undo.
- Are.na integration. It can return later as an ordinary component.
- Component source stored inside Documents. Components are files only.
- TypeScript, JSX and any build step.
- Pixel-faithful reproduction of the old editor layout. Only its visual language is kept.
- Old components not used by any reference document.
- Simulations that need memory between clock steps, such as the old physarium. This is a deliberate exception to decide later.
- Authentication or any non-local deployment.

## Further Notes

- Suggested build order, for `/to-tickets`: a tracer bullet through both seams first. That means the Document service with one transaction and undo, a browser client on the websocket, Evaluation of a trivial graph, and one Frame drawing a circle through Canvas. Then migration and mark capture. Then reference documents one at a time, smallest first, porting the components each needs. Then MCP and the headless client. Then the clock and export.
- Capturing old marks needs the old app running once. Its server doesn't start as-is (ESM without `"type": "module"`), so the capture step will need a minimal workaround that is applied outside `old/` or reverted, because `old/` must not be edited.
- The decisions behind this spec are recorded in `docs/adr/0001`–`0007`, the vocabulary in `GLOSSARY.md`, and the goal and principles in `docs/principles.md`.
