# 04: Agent tools and MCP in the Worker, no headless

**What to build:** Serve the MCP endpoint from the Worker, over the agent tools, with Documents addressed by id. Outputs and screenshots are asked of a connected browser tab only: with none connected, the tool answers "no viewer connected". There is no headless fallback in the Worker. Spec: `.scratch/cloud-and-accounts/spec.md` (Agents and MCP); ADR 0014.

**Blocked by:** 02

**Status:** resolved

- [x] An agent connected to the Worker's MCP endpoint can list, read and edit Documents, and its edits appear live in an open tab (read and edit by id: yes; "list" is a stub, see Comments)
- [x] Reading outputs and taking a screenshot work while a tab has the Document open
- [x] With no tab open, those tools answer "no viewer connected" instead of launching a browser
- [x] Reload components works through the Worker
- [x] The agent tools tests run over a Document room and pass

## Comments

- Point an MCP client at `http://localhost:8787/mcp` (Streamable HTTP, `npm run worker`). Tools take the Document's id (`/new` or `POST /api/documents` makes one). `wrangler dev` needs a free port: pass `--port` to use another.
- Shared, platform-free code now lives in `agent/`: `tools.js` (the agent tools; takes `documents`, `views`, `results`, `listComponents`), `mcp-server.js` (tool names/schemas; `headless: false` words the result tools as tab-only), `viewer-results.js` (moved from `server/`; `headless` is optional, and without it the answer is "no viewer connected"). `server/agent-tools.js` and `server/mcp.js` are now thin Node wrappers; Node behaviour (headless included) is unchanged. `listViewers` is now async.
- Worker: `worker/mcp.js` is a stateless `WebStandardStreamableHTTPServerTransport` at `/mcp` (no `McpAgent`); `worker/agent-tools.js` calls Document objects by Workers RPC. `DocumentObject` gained methods `read, log, apply, undo, view, views, viewers, getOutputs, screenshot, reloadComponents` and uses `createViewerResults` (so tab result requests, the old reload route and MCP share one path). `/api/documents/<id>/reload-components` now answers `viewers: [{ viewer, document: "document", ...result }]`.
- Left as a stub: `list_documents` answers `[]` in the Worker, because there is no Document index until the Documents page (ticket 03). Whoever lands the index wires it into `documents.list` in `worker/agent-tools.js`. `list_viewers` needs a `document` in the Worker (viewers live per Document object).
- `list_components` in the Worker reads `worker/generated/component-catalog.json`, written by `scripts/component-manifest.js` at wrangler start and on `components/` changes (the Worker cannot import browser modules). Edits to a component's schema show up after that rebuild.
- Tests: `test/worker/mcp.test.js` (real MCP client over the harness, websockets playing tabs, incl. answering outputs/screenshot/reload requests). `test/agent-tools.test.js` still runs the tools over a room.
- Needs a real browser check: a real tab answering `get_outputs` and `screenshot` through the Worker (the tab's responses are only simulated), and a component edit followed by `reload_components` against `wrangler dev` with a real tab.
