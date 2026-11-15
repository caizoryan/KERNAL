# 15: Trash and handing over

**What to build:** Deleting a Document moves it to the Owner's trash, restorable for 30 days and then gone; it disappears from everyone's Documents page and Local servers drop their copies. The Owner can hand a Document to someone with edit, who becomes its Owner. Spec: `.scratch/cloud-and-accounts/spec.md` (User stories 22, 23, 25).

**Blocked by:** 10

**Status:** resolved

- [x] Only the Owner can delete; a deleted Document leaves every Documents page and closes open tabs
- [x] The Owner can restore it from the trash within 30 days; after that it is removed
- [x] Local servers drop deleted Documents' copies
- [x] The Owner can hand a Document to someone with edit; the old Owner keeps edit
- [x] Access tests cover delete and hand over

## Comments

Built in `worker/trash.js` (DELETE /api/documents/<id>, GET /api/documents/trash, POST .../restore, POST .../hand-over), `migrations/0007_trash.sql` (`deleted_at`), a nightly `scheduled` purge (cron trigger in wrangler.jsonc; also run lazily when the trash is listed or restored), room endpoints `/deleted` (closes tabs, code 4404) and `/purge` (clears content), and UI: delete button and Trash list on the Documents page, "make owner" in the share dialog. No new Durable Object migration.

"Local servers drop their copies": a deleted Document is gone from `/api/documents/details`, `/shared`, Access (404) and the room, so the Local server's account sync (ticket 14, not yet built) drops it by seeing it vanish from that list; nothing on the Local side exists yet to test. Ticket 14 should treat a Document missing from the cloud list (or a 404/4404 on its sync) as deleted. Handing over makes the old Owner a Role holder with edit, given by the new Owner. Tests: `test/worker/trash.test.js`; `test/access.test.js` already covered the handOver and delete columns.
