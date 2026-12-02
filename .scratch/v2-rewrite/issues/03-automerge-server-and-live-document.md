# 03: Automerge document engine, DocumentObject DO, and live WebSocket room

**What to build:** Replace the old Snapshot+Log room adapter with a pure Automerge-native document engine and `DocumentObject` Durable Object so browsers and tests can connect over WebSocket, commit named Transactions in a single Automerge pass, undo per-Account while preserving collaborators' newer fields (ADR 0021), stream ephemeral presence/cursors/View state (Graph/Tune + filters), and forward viewer RPC requests for evaluated outputs and screenshots.

**Blocked by:** 01: Worktree scaffold, zero-build vendors, and Worker bindings, 02: Engine tracer bullet — operations, 2-kind edges, expressions, and compiled evaluator

**Status:** done

- [x] Pure in-memory tests on the document engine verify single-pass Automerge transaction commit, per-Account undo preserving other Accounts' later field changes, and incremental change-metadata caching
- [x] `DocumentObject` persists chunked Automerge state in DO SQLite, exposes typed Workers RPC methods (no fake-URL `stub.fetch` or `x-*` header forwarding), and handles hibernating WebSocket connections for live Document + View state sync
- [x] Single-Document viewer RPC requests route to an authenticated browser tab of the same Account and return a clear error when no viewer is connected (ADR 0014, no headless fallback)
- [x] Declarative Worker router authenticates requests/WebSockets, enforces Owner/Role/link-access permissions, and delivers live updates between two connected tabs in integration tests

## Comments

Built `server/document-engine.js` (pure; commit/undo/save/flush, Log decoded once and extended per commit), `server/document-object.js` (SQLite chunks compacted after 50, View states in SQL, hibernating WebSockets, viewer RPC), `server/auth.js` (local mode + D1 session cookie lookup, `permission()` from owner/roles/link), declarative `server/index.js`. Tests: `test/server/document-engine.test.js`, `test/worker/document.test.js` (cloud mode, seeded D1 users/sessions).
Log entry author is the Account id. Link access needs a signed-in Account (no anonymous). Undo only; redo, restore, history timeline, merge are later tickets. Commits don't touch `documents.updated` yet. Ticket 12 adds Bearer/API-key auth inside `authenticate`.
