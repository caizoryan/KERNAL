# 14: On-open cloud sync and manual Diff-and-Sync All

**What to build:** Implement local↔cloud synchronization without any background `AccountSync` DO or polling alarms: open Documents in local mode maintain a live Automerge WebSocket sync session with the cloud `DocumentObject` (including offline-divergence fork protection per ADR 0022), and a manual "Sync" button on the Documents/Board UI triggers `POST /api/sync` to compare local vs cloud D1 metadata, sync only changed/missing Documents via `DocumentObject.syncOnce()`, merge Library drafts (with conflict copies) & immutable versions, refresh Trust records into local D1, and report results via `<ui-toast-region>`.

**Blocked by:** 03: Automerge document engine, DocumentObject DO, and live WebSocket room, 04: Content-addressed component versions, VFS Library DO, and Trust, 12: Accounts, sharing, pages, and direct MCP server, 13: History timeline, Restore, Branches, and Merge preview

**Status:** ready-for-agent

- [ ] Opening a Document locally establishes a live Automerge peer sync link with the cloud; if offline edits were refused (lost role or deleted remotely), local changes are preserved as a new owned Document before rebuilding from the cloud
- [ ] Manual "Sync" button (`POST /api/sync`) diffs local vs cloud metadata and syncs only Documents whose heads or existence differ, avoiding redundant transfers on unchanged Documents
- [ ] Manual sync also performs 3-way Library draft merge (producing `<name>.conflict-local-<date>-<time>.<ext>` on simultaneous edits), syncs immutable user component versions, and refreshes Trust records into local D1
- [ ] UI surfaces sync progress, counts (`synced`, `pulled`, `conflicts`), and errors via `<ui-toast-region>` with integration tests covering offline edit merge, permission-loss fork, and selective diff sync
