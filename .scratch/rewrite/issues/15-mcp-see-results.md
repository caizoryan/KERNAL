# 15: MCP: see results

**What to build:** An agent can see evaluated results: a node's outputs or error, and screenshots of a viewer's view or a single Frame. Requests go to the user's open browser client first; if none is connected the server launches a headless Playwright client running the same app. An agent can also tell clients to reload components after writing a component file to disk.

**Blocked by:** 14 (MCP: read and edit); 06 (Marks and renderers)

**Status:** done

- [x] MCP tools: get outputs (node), screenshot (view or Frame), reload components
- [x] With a browser open, outputs and screenshots come from it
- [x] With no browser open, the server launches a headless client and answers from it
- [x] An agent writes a new component file, calls reload components, and can then add that component via a transaction

## Comments

- Implemented 2026-10-17. Added `get_outputs`, `screenshot`, and `reload_components` to MCP. Browser replies are correlated to their socket and wait for the requested Document version.
- Open viewers take priority. A lazy Playwright client runs the same app when none is available, restoring saved view state and viewport dimensions. Headless captures are serialized per Document and all managed clients close with the server.
- Captures return PNG image content. Frame captures read the displayed Canvas or SVG surface; view captures preserve styles, form values, scroll offsets, and canvas pixels.
- Component reload refreshes the module catalog and relative helper graph, rebuilds controls, and re-evaluates nodes without navigating or writing a Document transaction. Broken modules remain isolated node errors.
- Validation: all 73 regular tests pass. `npm run test:browser` verifies the real MCP endpoint with live and headless clients, exact Frame pixels, module/helper reloads, viewer preference, and concurrent offline-view captures. See `docs/mcp.md`.
