# 03: Durable storage and many Documents

**What to build:** Work survives crashes and restarts, and the server hosts many Documents. Each Document is a folder with an append-only log and a snapshot; the snapshot is written on an interval and on request; on startup the server loads the snapshot and replays later log entries. Each Document has its own URL; switching is navigation, never a merge. Documents can be listed and created.

**Blocked by:** 01 (Tracer bullet: one Document end to end)

**Status:** ready-for-agent

- [ ] The log gains one line per applied transaction; the snapshot records the last log position it includes and is written on an interval and on request
- [ ] After a server restart, the Document equals its state before the restart, and undo still works
- [ ] Each Document has its own URL and websocket channel; opening another Document replaces the view
- [ ] Documents can be listed and created
- [ ] Names that would escape the documents folder are rejected; the server serves nothing outside the app, components and documents
- [ ] Seam-2 tests cover restart/replay, isolation between Documents, and path rejection
