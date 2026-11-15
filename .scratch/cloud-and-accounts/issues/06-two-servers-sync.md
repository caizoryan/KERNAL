# 06: Two servers sync a Document

**What to build:** A room can sync with a peer room over the Automerge sync protocol, so two servers holding the same Document (later, a Local server and the cloud) converge after being edited apart. When a sync brings in changes, the room sends its Viewers the difference as one Transaction of Operations named for the merge, so the browser's pending handling is unchanged. An Operation that no longer applies to a copy that has diverged (a `set` on a node removed elsewhere) is left out, not thrown. In this ticket a `wrangler dev` instance can be pointed at another one as its peer, without authentication. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room).

**Blocked by:** 05

**Status:** resolved

- [x] Room test: two rooms edited apart, then synced, hold equal Documents and equal Logs
- [x] Room test: Viewers of each room receive the other's changes as one Transaction, and a tab's pending Transactions survive it
- [x] Room test: an edit to a node the other side removed is skipped, and the rest of the merge applies
- [x] Two `wrangler dev` instances, one pointed at the other, sync a Document both ways, including after one was stopped, edited and restarted
- [x] A Miniflare test runs two Workers and checks they converge

## Comments

- A room syncs through `room.peer()` (`generate()` / `receive(bytes)`, over `storage.peer()` in `worker/automerge-storage.js`). A merge is not a Log entry: Viewers get one Transaction named `merge` (no id, author `sync`) whose Operations are the plain difference between the Document before and after (`room/diff.js`); nothing is sent if it is empty. An edit to a node removed elsewhere needs no special case: Automerge drops it in the merge, so the diff never contains it.
- The Log order after a merge is made canonical (causal order, ties by time then hash) so merged copies hold equal Logs. Entry positions can repeat after a merge and `undoes`/`redoes` still use them: ticket 09 should use change hashes.
- Worker: `/sync?document=<id>` is a binary websocket; the Document object follows the `PEER` var (a URL under `wrangler dev --var PEER:<url>`, a service binding in Miniflare tests, because a Miniflare Worker cannot open a websocket to another harness's URL). It connects when the object is next asked for something and reconnects by a 2 s alarm; no authentication. A Document made on the pointed-at side's peer arrives by sync (the receiving side makes no copy of its own).
- `test/worker/worker-dev.test.js` now picks a free port (`test/support/wrangler-dev.js`).
- Needs a real browser: two tabs, one on each server, editing the same Document under `npm run worker` and `wrangler dev --var PEER:...`; the merge Transaction in an open tab (selection, pending drag).
