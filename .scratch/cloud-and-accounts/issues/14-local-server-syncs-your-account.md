# 14: The Local server syncs your Account

**What to build:** Local mode is configured with the cloud's address and one of the person's API keys. It keeps an offline copy of every Document the Account owns and every Document shared with it that it has opened, syncing each with the cloud whenever it can reach it. Documents created offline reach the cloud on reconnect. When the cloud refuses a copy's changes (the Account lost edit, or the Document was deleted), the Local server saves its copy as a new Document the Account owns, rebuilds the original from the cloud, and tells the person. Sharing and link access cannot be changed from the Local server. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room); ADR 0022.

**Blocked by:** 06, 13

**Status:** resolved

- [x] A fresh Local server pulls down all the Account's Documents
- [x] Edits made offline, on both sides, merge on reconnect
- [x] A Document created offline appears in the cloud on reconnect
- [x] Losing edit while offline: the offline edits are saved as a new Document owned by the Account, the original matches the cloud, and the person is told
- [x] A shared Document is synced once opened, and dropped when access is removed
- [x] The Local MCP endpoint needs no key
- [x] A Miniflare test: a Local Worker and a cloud Worker sync through an API key

## Comments

**Built (ticket 14).**

- **Configuring a Local server:** two Worker values, `CLOUD_URL` (the cloud's origin) and `CLOUD_KEY` (an API key made on the cloud's `/account` page), put in `.dev.vars` (now gitignored) next to the repo for `npm run worker`, or `--var` / `--secret`. With both set the Local Worker syncs; without them it behaves as before. There is no settings page: the Documents page shows the state ("Synced with the cloud as <username>", offline, or key refused) and any notices. `PEER` (the older keyless Local-to-Local link, and the service binding in tests) is used as the address if set.
- **How it works:** `worker/account-sync.js` (Durable Object `AccountSync`, binding `SYNC`, DO migration `v8`) wakes by alarm every 5 s and whenever the Local Worker is used. It lists the cloud's owned (`/api/documents/details`) and shared (`/api/documents/shared`) Documents with the key, makes each owned one known locally under its id, and pokes each Document object (`/follow`), which keeps a `/sync` websocket to the cloud with `Authorization: Bearer <key>` (ticket 06's protocol). Names come from the cloud. `worker/cloud-link.js` holds the config and `cloudFetch`.
- **Cloud side:** `/sync?document=<id>` now takes an API key (401 otherwise, 404 for a Document its Account cannot see, deleted ones included) and tells the room the Role (`x-role`). A view-only key that sends changes is closed with 4403 unmerged; a deleted Document closes sync with 4404, so does removing the Account's Role. `POST /api/documents { id, name }` registers a Document made offline under its own id (only the row; content arrives by sync, so two copies never start independent Automerge histories).
- **Created offline:** a local Document the cloud never listed is registered, then syncs. A local Document the cloud once listed and now does not is deleted.
- **Refused changes:** on 4403, or when a deleted Document held changes the cloud never saw (tracked as the heads the cloud was last known to share, `cloudHeads`), the copy is saved as a new Document `"<name> (offline copy)"` (same history, new id, registered to the Account on the next round), the original is emptied and rebuilt from the cloud (4403) or dropped (deleted), and a notice is kept (`GET /api/sync`, `POST /api/sync/notices/<id>/dismiss`; shown on the Documents page). A Document with no unsynced changes is just dropped, silently. Requirement from ticket 15 is met: missing from the cloud list, sync 404, or close 4404 drops the Local copy (tested, online and offline).
- **Shared:** the Local server's `/api/documents/shared` shows the cloud's last list; a Document in it is fetched when a tab first opens it (`/ws` waits up to 10 s for it) and from then on synced; dropped when access is removed or it is deleted.
- **MCP:** the Local `/mcp` still needs no key (tested).
- **Doc object fix found on the way:** the link to the cloud only completes while a request to the object is open under Miniflare, so short requests now wait (up to 5 s) for it, and a link stuck "connecting" over 15 s is retried. An old link's close can no longer clear a newer one. Emptying a Document (`/purge`, `/reset`) deletes rows, not tables.
- **Tests:** `test/worker/local-sync.test.js` (6 Miniflare tests: a cloud Worker, a Local Worker with a key, and `test/support/gate-worker.js`, a Durable Object relay that can cut every socket so "offline" is real).
- **Not done / for a human:** Local's username is still `LOCAL_USERNAME` (ADR 0022's "Local always knows the username" would need `identify` to use the synced username; the synced name is in `/api/sync`). The Local server's Trust copy (`localCopy` in `worker/trust.js`) is not filled yet. A rename made on the Local server is overwritten by the cloud's name. Library sync is not part of this ticket. Not tried against a real `wrangler dev` pair or in a browser (the banner on the Documents page is unseen).
