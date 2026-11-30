# 01: Document at a Log position

**What to build:** The server can return the Document as it was at a Log position. `worker/automerge-storage.js` gains "heads at position n" (heads of the first n changes in `entries()` order) and "Document at position n" (`Automerge.toJS(Automerge.view(copy, heads))`), the Document's Durable Object answers it over the socket or HTTP, and the MCP `get_document` tool takes an optional `position`. Spec: `.scratch/history/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] Position n gives the Document after the first n Log entries on a linear Log
- [x] Every position is valid after two diverged copies merge
- [x] Rebuilt Documents are cached every N positions
- [x] `get_document` with `position` returns the past Document
- [x] Tests cover linear and merged Logs
