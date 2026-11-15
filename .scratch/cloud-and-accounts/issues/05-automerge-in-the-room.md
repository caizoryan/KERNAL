# 05: Automerge in the Document room

**What to build:** The room keeps its Document as an Automerge copy. Browsers are unchanged: they send Transactions, and the room applies each to its Automerge copy and broadcasts the applied Transaction as today. Each Transaction's name, author and inverse are carried with its Automerge change, so the Log and the undo order are rebuilt from the copy alone after a restart. Automerge (with its WASM) is loaded only by the Worker. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room); ADRs 0015, 0025.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] The room's storage holds the Automerge copy; the Document Viewers receive is the same plain, immutable value as before
- [ ] The Log (name, author) and undo and redo survive a restart, rebuilt from the Automerge copy
- [ ] No browser page loads Automerge
- [ ] The room tests from ticket 01 pass unchanged
- [ ] Editing, undo and reload in two tabs under `wrangler dev` behave as before
