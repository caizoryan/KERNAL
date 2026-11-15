# 02: The Board under wrangler dev

**What to build:** Run the app as a Cloudflare Worker with one Durable Object per Document, locally under `wrangler dev`, beside the Node server (which stays the daily tool until ticket 22). The Worker serves the app, core, vendor and component files; the Document Durable Object wraps the Document room with Durable Object storage. Documents are known by a random id, and their URL carries it; a name is a label. Local mode only: no authentication. The Worker is bundled by wrangler; nothing the browser loads is built. Spec: `.scratch/cloud-and-accounts/spec.md` (Runtime and routing); ADRs 0016, 0022.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `wrangler dev` serves the Board for a Document addressed by id
- [ ] Two tabs on the same Document see each other's edits live; undo and redo work
- [ ] A Document survives stopping and restarting `wrangler dev`
- [ ] Component reloading still works under the Worker
- [ ] The Node server still runs unchanged beside it
- [ ] A Miniflare test opens a websocket to a Document through the Worker, sends a Transaction and receives it back
