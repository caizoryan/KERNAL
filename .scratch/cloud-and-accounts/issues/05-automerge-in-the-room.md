# 05: Automerge in the Document room

**What to build:** The room keeps its Document as an Automerge copy. Browsers are unchanged: they send Transactions, and the room applies each to its Automerge copy and broadcasts the applied Transaction as today. Each Transaction's name, author and inverse are carried with its Automerge change, so the Log and the undo order are rebuilt from the copy alone after a restart. Automerge (with its WASM) is loaded only by the Worker. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room); ADRs 0015, 0025.

**Blocked by:** 02

**Status:** resolved

- [x] The room's storage holds the Automerge copy; the Document Viewers receive is the same plain, immutable value as before
- [x] The Log (name, author) and undo and redo survive a restart, rebuilt from the Automerge copy
- [x] No browser page loads Automerge
- [x] The room tests from ticket 01 pass unchanged
- [ ] Editing, undo and reload in two tabs under `wrangler dev` behave as before (checked with websocket scripts; real browser tabs still to check)

## Comments

- The room is unchanged (`room/document-room.js`, ticket 01 tests pass untouched). The Automerge copy lives in the room's **storage**: `worker/automerge-storage.js` (`createAutomergeStorage(persistence)`) implements the same `load / appendLog / saveSnapshot` contract. `appendLog(entry)` applies the entry's Operations as one Automerge change whose message is the whole Log entry (name, author, inverse, undoes/redoes, rename, position). `load()` rebuilds the plain Document (`Automerge.toJS`) and the Log from the change messages alone, so the room rebuilds its undo and redo order exactly as before. Automerge is imported only there; the room still imports only relative paths and a test checks no browser-side directory mentions Automerge.
- Durable Object persistence (`worker/do-storage.js`): a `base` table (the saved copy cut into 1 MB rows) and a `changes` table (one row per Transaction). The room's snapshot timer compacts the rows into a new base, so no value nears the 8 MB limit. A Document made under ticket 02 (plain `snapshot` and `log` tables) is replayed into an Automerge copy on first load and the old tables dropped (that path has no automated test).
- Plain `import "@automerge/automerge"` bundles and runs under workerd (checked by `test/worker/*`, which run a real `wrangler dev`); no slim/wasm fallback was needed. Nothing creates or loads a copy at module top level.
- **Node server decision:** the Node host keeps `server/file-storage.js` and today's `documents/` folders; it does not load Automerge. The room works with either storage, so ticket 21 and 22 can move the Node side (or retire it) without touching the room. Least risk: no change to the daily tool.
- Tests: `test/automerge-room.test.js` (room over Automerge storage: apply and broadcast, Log and undo/redo after restart, compaction, rejected Transactions leave the copy alone, empty Transactions, arrays and removals); `test/worker/worker-dev.test.js` now edits, undoes, redoes, undoes, restarts `wrangler dev`, and checks the Log, the Document and a redo.
- **Finding:** Automerge returns map keys sorted, so after a restart `nodes` and `edges` come back in key order, not insertion order. `core/route-groups.js` solves tie chains "in original Edge order" (`Object.keys(edges)`) and ids are random, so tie routing order can differ between a live room and a restarted one. Needs a decision before this reaches users (give Edges an explicit order, or make route-groups order deterministic).
- Still needs a real browser: two tabs editing, undo and reload under `npm run worker`, including after a restart.
