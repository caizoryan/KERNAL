---
Status: superseded by ADR-0015 (ordering) and ADR-0021 (undo)
---

# Edits are transactions ordered by the server into an append-only log

Every change to a Document is a transaction: a named group of operations that apply together (e.g. "move node": set x, set y). Clients (browser tabs, agents) send transactions to the server; the server applies them in arrival order, appends them to the Document's log, and broadcasts them to every viewer. A client may show its own edit immediately; if edits collide, the server's order wins. An agent's edit is just another transaction, so a user watching in the browser sees agent edits land live.

## Considered Options

- **Automerge (CRDT)**: rejected for now (since reversed: ADR 0015). Its main benefit, merging after offline divergence, barely applies when the server is local and always reachable; it costs a WASM dependency and bring-your-own undo. This could be revisited later if offline or multi-machine editing becomes a goal. Keeping it possible depends on one rule: clients only ever *send transactions*; nothing else writes to Document storage.
- **Single client lock**: rejected; the agent must be able to edit while a user watches the result live.

## Undo

Undo reverts the most recent not-yet-undone transaction in the Log, regardless of who made it, by appending its inverse. A per-author undo was considered and rejected for simplicity: one Log, one undo order.
