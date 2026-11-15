# 01: Document room module

**What to build:** Today a Document's server-side life is split between the document service (storage, Log, undo) and the websocket handling in the server's entry point (subscribe, broadcast, rejections, View state, result requests). Pull all of it into one **Document room** module with no Node, file system or socket code: it is handed storage and a way to send to Viewers, and it answers Viewers connecting, Transactions, undo and redo, View state, snapshots and the recent Log. The Node server becomes a thin adapter over it, so behaviour is unchanged. This is the seam every later ticket builds on, and the module each Document's Durable Object will wrap. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] The room takes injected storage and a send function, and imports nothing from Node, the file system or `ws`
- [ ] Connecting a Viewer sends the Document, the recent Log and its View state, as today
- [ ] Transactions apply in arrival order, are broadcast to every Viewer, and a failing one is rejected to its sender only
- [ ] Undo, redo, rename-follows-selection and snapshots behave exactly as today
- [ ] An in-memory storage exists for tests; the Node server supplies a file-backed one that reads and writes today's `documents/` folders unchanged
- [ ] Today's document service, transactions, rename and log tests are moved onto the room's interface and pass
- [ ] The app under `npm start` works exactly as before: checked by editing in two tabs and undoing
