# Goals and principles

## Goal

A local, browser-based node-graph tool that is both:

- a **graphics engine**: one render-agnostic graphic language (marks) that renders to canvas, SVG, PDF, PNG, JPEG, MP4 and more;
- a **relational engine**: components interoperate inside a constrained environment that already decides how state is held, how values flow, and how edits happen, so a new component is small and adding one is mostly declaring data.

The server holds the Document and is its source of truth. Browsers and agents are viewers: an agent can read and edit the Document, see evaluated results and screenshots, and write new components that a browser picks up on reload; a user watching in the browser sees agent edits land live.

## Principles

1. **The environment decides; components declare.** State handling, data flow, edits and UI controls are built into the environment. A component is a schema, a pure transform, and (rarely) a custom control. (ADR 0001, 0003)
2. **One source of truth per kind of state.** The Document (on the server) holds what the graph *is*; view state (on the server, per viewer) holds how it is being *looked at*; evaluation results are derived and never stored. (ADR 0001, 0002)
3. **Every change is a named transaction in one Log.** Users, tabs and agents all edit the same way; undo appends an inverse. (ADR 0003)
4. **Relations are first-class.** Edges, variables and functions are all understood by evaluation itself, never implemented as side effects inside components.
5. **No build step.** The code that runs is the code in the repo: plain ES modules, vendored Solid core, no JSX, no compiler. (ADR 0004)
6. **Readable and easy to traverse.** A newcomer, human or agent, can find where anything happens by following file names. No dead code, no duplicated logic, no archives.
7. **One clock.** A single animation-frame loop provides time as an input; components hand it per-frame work instead of running their own loops. Time-based output is reproducible. (ADR 0005)
8. **One broken node never breaks the graph.** A throwing transform, a component file that fails to load, or a cycle marks only the affected nodes as errored, visible on the Board and to agents; downstream nodes see "no value" and carry on.
9. **Keep the old look, not the old layout.** Output is held to the reference documents' marks. The editor keeps the old visual language (blue `#68A0D4`, red `#D46883`, `font.otf`, the connector arrows, the node style and restraint) as design tokens in one CSS file, captured once from screenshots of the old Board; layouts may improve where the new model needs it.
10. **Minimal tests, aimed at what matters.** Reference documents prove the old logic survived; a small number of tests cover the environment's core (evaluation, transactions). Not every component needs its own test.

## Agents

An agent connects through an MCP server built into the server process. It can read everything a user can see and edit only the way a user does:

- **Read**: the Document, the Log, a viewer's view state, the component list (schemas, inputs, outputs), a node's evaluated outputs (computed by a browser client, headless if none is open), screenshots of a view or a frame.
- **Write**: apply a transaction, undo, tell clients to reload components.
- **Components** are written as files directly on disk, not through MCP, so they stay visible to git.

## Scope of the first implementation

- Old documents: migrated once into the new format and kept as reference documents, each paired with the marks the old app produced for it.
- Components: every component a reference document uses (about 38), ported reference document by reference document, smallest first. Unused old components are dropped.
- Renderers: Canvas (including PNG/JPEG export) and SVG only. PDF and MP4 come later. (ADR 0006)
- Server: Node with built-in `http` for static files; dependencies limited to `ws` (websocket), `@modelcontextprotocol/sdk` (MCP) and Playwright (headless client). No Express, no build step on the server either.
- Out of scope: Are.na integration. If it returns, it is an ordinary component (a content source), needing no environment change.
