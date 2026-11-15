# 01: Document room module

**What to build:** Today a Document's server-side life is split between the document service (storage, Log, undo) and the websocket handling in the server's entry point (subscribe, broadcast, rejections, View state, result requests). Pull all of it into one **Document room** module with no Node, file system or socket code: it is handed storage and a way to send to Viewers, and it answers Viewers connecting, Transactions, undo and redo, View state, snapshots and the recent Log. The Node server becomes a thin adapter over it, so behaviour is unchanged. This is the seam every later ticket builds on, and the module each Document's Durable Object will wrap. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room).

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] The room takes injected storage and a send function, and imports nothing from Node, the file system or `ws`
- [x] Connecting a Viewer sends the Document, the recent Log and its View state, as today
- [x] Transactions apply in arrival order, are broadcast to every Viewer, and a failing one is rejected to its sender only
- [x] Undo, redo, rename-follows-selection and snapshots behave exactly as today
- [x] An in-memory storage exists for tests; the Node server supplies a file-backed one that reads and writes today's `documents/` folders unchanged
- [x] Today's document service, transactions, rename and log tests are moved onto the room's interface and pass
- [ ] The app under `npm start` works exactly as before: checked by editing in two tabs and undoing (websocket-level check done with two sockets; two real browser tabs not checked)

## Comments

- The module is `createDocumentRoom({ storage, send, recent })` in `room/document-room.js`: one room per Document, platform-free (a test checks `room/` imports only relative paths). `room/memory-storage.js` is the in-memory storage; `room/view-states.js` moved here from `server/`.
- A connection is an opaque value; the room calls `send(connection, message)` with the existing websocket messages. Interface: `connect`, `disconnect`, `receive` (transaction, undo, redo, view, snapshot; failures go back as `rejected` to the sender), plus `apply`/`undo`/`redo` for agents (these broadcast too), `read`, `log`, `view`, `views`, `snapshot`, `snapshotIfChanged`, `ready`.
- Storage is `load() -> { snapshot, log }`, `appendLog(entry)`, `saveSnapshot(snapshot)`. `server/file-storage.js` is the file-backed one (unchanged `documents/` layout). `server/document-service.js` is now only the Node host: one room per name, listing, dates, previews, and the snapshot timer; the agent tools no longer take a `broadcast`.
- Left to the adapter on purpose: subscribe routing, viewer-results (outputs, screenshots, reload), the snapshot interval timer.
- The last checkbox (two real browser tabs, undo) is not ticked: only a websocket-level check with two sockets was done.
- `test/ribbon.test.js` fails on this branch before and after this ticket (missing `ribbonFrame` export); unrelated.
