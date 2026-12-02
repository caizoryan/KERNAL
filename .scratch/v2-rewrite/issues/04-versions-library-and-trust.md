# 04: Content-addressed component versions, VFS Library DO, and Trust

**What to build:** Implement immutable component version storage in R2 (`LibraryObject` DO + versions service) where every component is named `owner/name`, Core version IDs are content hashes of their files from byte 1 (ADR 0036 without backfill sweeps), and each published Version record stores its `{ schema, inputs, outputs, handles, time }` manifest metadata (eliminating `acorn` AST parsing and 422 round-trips). Support Library draft file operations, creating versions when a Document takes a component, updating a Document along its version tree, and per-Account Trust gating (ADR 0023) stored in unified D1.

**Blocked by:** 01: Worktree scaffold, zero-build vendors, and Worker bindings, 03: Automerge document engine, DocumentObject DO, and live WebSocket room

**Status:** ready-for-agent

- [ ] Core components publish on startup/deploy with file-hash version IDs so independent local and cloud servers compute identical IDs for identical files
- [ ] Immutable Version records persist component manifest metadata (`schema`, `inputs`, `outputs`, `handles`, `time`) and serve files cleanly at `/versions/<id>/...` with shared runtime imports resolved via import map
- [ ] `LibraryObject` DO exposes typed Workers RPC for VFS draft file operations (`ls`, `find`, `read`, `write`, `mkdir`, `cp`, `mv`, `rm`), Duplicate, and Zip download, creating immutable versions when a Document adds or updates a component
- [ ] Trust records live in D1 for both local and cloud modes; untrusted third-party component versions in an opened Document are gated behind a prompt until trusted
