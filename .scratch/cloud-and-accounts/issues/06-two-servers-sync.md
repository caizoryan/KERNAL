# 06: Two servers sync a Document

**What to build:** A room can sync with a peer room over the Automerge sync protocol, so two servers holding the same Document (later, a Local server and the cloud) converge after being edited apart. When a sync brings in changes, the room sends its Viewers the difference as one Transaction of Operations named for the merge, so the browser's pending handling is unchanged. An Operation that no longer applies to a copy that has diverged (a `set` on a node removed elsewhere) is left out, not thrown. In this ticket a `wrangler dev` instance can be pointed at another one as its peer, without authentication. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room).

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Room test: two rooms edited apart, then synced, hold equal Documents and equal Logs
- [ ] Room test: Viewers of each room receive the other's changes as one Transaction, and a tab's pending Transactions survive it
- [ ] Room test: an edit to a node the other side removed is skipped, and the rest of the merge applies
- [ ] Two `wrangler dev` instances, one pointed at the other, sync a Document both ways, including after one was stopped, edited and restarted
- [ ] A Miniflare test runs two Workers and checks they converge
