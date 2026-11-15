# 02: The Board under wrangler dev

**What to build:** Run the app as a Cloudflare Worker with one Durable Object per Document, locally under `wrangler dev`, beside the Node server (which stays the daily tool until ticket 22). The Worker serves the app, core, vendor and component files; the Document Durable Object wraps the Document room with Durable Object storage. Documents are known by a random id, and their URL carries it; a name is a label. Local mode only: no authentication. The Worker is bundled by wrangler; nothing the browser loads is built. Spec: `.scratch/cloud-and-accounts/spec.md` (Runtime and routing); ADRs 0016, 0022.

**Blocked by:** 01

**Status:** resolved

- [x] `wrangler dev` serves the Board for a Document addressed by id
- [x] Two tabs on the same Document see each other's edits live; undo and redo work
- [x] A Document survives stopping and restarting `wrangler dev`
- [x] Component reloading still works under the Worker
- [x] The Node server still runs unchanged beside it
- [x] A Miniflare-based test opens a websocket to a Document through the Worker, sends a Transaction and receives it back

## Comments

- Run with `npm run worker` (`wrangler dev --persist-to .local-state`, default port 8787). Open `http://localhost:8787/new`: it creates a Document with a random id and redirects to `/d/<id>`. `POST /api/documents` returns `{ id }`. The Documents page and names as labels are ticket 03.
- Tests: `npm test` runs them (`test/worker/worker.test.js` uses wrangler's `createTestHarness` with real websockets; `test/worker/worker-dev.test.js` spawns the real `wrangler dev` on port 8791, restarts it, and checks a Document survives and an edited component is served live). `npm run test:worker` runs just those. Wrangler's harness is used, not Miniflare directly.
- Layout: `wrangler.jsonc`; `.assetsignore` serves only `app/ core/ vendor/ components/` from the repo root; `worker/index.js` routes, `worker/document-object.js` wraps the room, `worker/do-storage.js` is room storage over the DO's SQLite. `scripts/component-manifest.js` (wrangler `build.command`, watching `components/`) writes the gitignored `worker/generated/components.json` that `/api/components` serves.
- One browser change: `app/channel.js` opens `/ws?document=<id>` so the Worker can pick the Durable Object before `subscribe`; the Node server ignores the query.
- Two real browser tabs under `wrangler dev` were checked by the coordinator on 2026-11-15: an added node appeared live in the other tab, and undo and redo from that tab reached both. Still unchecked: an agent-triggered component reload (ticket 04 adds the MCP tool; for now `POST /api/documents/<id>/reload-components` asks each tab).
