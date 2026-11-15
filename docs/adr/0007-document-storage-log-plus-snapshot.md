---
Status: superseded by ADR-0015 (Automerge) and ADR-0016 (Durable Object storage)
---

# A Document is stored as an append-only log plus a periodic snapshot

Each Document is a folder holding `log.jsonl` (one transaction per line, appended as each transaction is applied) and `document.json` (the current state). The snapshot is written on an interval or whenever someone asks for it, not on every transaction. On startup the server loads the snapshot and replays any log entries after it; undo and authorship survive restarts. Both files are plain text so people and agents can read and diff them.

## Considered Options

- **Snapshot only**: rejected; loses the Log (undo, who-did-what) on restart.
- **Log only**: rejected; no single file shows what the Document currently is.

## Many Documents per server

The server hosts a `documents/` folder of Document folders. Each Document has its own URL and websocket channel; the server keeps a Log in memory only for Documents someone has open. Switching Documents is navigation, never a merge into the open one (the old app's channel-switch merge bug).
