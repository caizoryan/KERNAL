# 01: Tracer bullet: one Document end to end

**What to build:** Start the server, open a Document in the browser, and see it on a Board. A number node feeds a circle node, which feeds a Frame drawn through the Canvas renderer. Changing the number through its generated control sends a transaction to the server, which logs it and broadcasts it; the Frame redraws. This lays the thinnest path through every layer: server (`http` + websocket), Document service, vendored Solid client with `h`, Board, schema-generated controls, Evaluation, marks and the Canvas renderer. Spec: `.scratch/rewrite/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] The server starts with one command and serves the app, vendored Solid core (static ES modules, no build step) and the components folder
- [ ] A browser opening a Document's URL receives the Document over the websocket and shows its nodes on a Board
- [ ] A number component, a circle component and a Frame exist as plain component modules (schema, inputs, outputs, pure transform)
- [ ] Evaluation (a DOM-free module) turns the Document into per-node outputs; the circle outputs a mark in points; the Frame draws it via Canvas 2D
- [ ] Editing the number's generated control sends a named transaction; the server applies it, appends it to the Document's log, and broadcasts it; the Frame updates
- [ ] A snapshot can be written on request
- [ ] One seam-1 test (evaluate a small Document → expected mark) and one seam-2 test (apply a transaction → Document and log updated) run with Node's built-in test runner
