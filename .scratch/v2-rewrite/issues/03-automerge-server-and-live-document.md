# 03: Automerge document engine, DocumentObject DO, and live WebSocket room

**What to build:** Replace the old Snapshot+Log room adapter with a pure Automerge-native document engine and `DocumentObject` Durable Object so browsers and tests can connect over WebSocket, commit named Transactions in a single Automerge pass, undo per-Account while preserving collaborators' newer fields (ADR 0021), stream ephemeral presence/cursors/View state (Graph/Tune + filters), and forward viewer RPC requests for evaluated outputs and screenshots.

**Blocked by:** 01: Worktree scaffold, zero-build vendors, and Worker bindings, 02: Engine tracer bullet — operations, 2-kind edges, expressions, and compiled evaluator

**Status:** ready-for-agent

- [ ] Pure in-memory tests on the document engine verify single-pass Automerge transaction commit, per-Account undo preserving other Accounts' later field changes, and incremental change-metadata caching
- [ ] `DocumentObject` persists chunked Automerge state in DO SQLite, exposes typed Workers RPC methods (no fake-URL `stub.fetch` or `x-*` header forwarding), and handles hibernating WebSocket connections for live Document + View state sync
- [ ] Single-Document viewer RPC requests route to an authenticated browser tab of the same Account and return a clear error when no viewer is connected (ADR 0014, no headless fallback)
- [ ] Declarative Worker router authenticates requests/WebSockets, enforces Owner/Role/link-access permissions, and delivers live updates between two connected tabs in integration tests
