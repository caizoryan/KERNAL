# 02: Transactions you can trust: atomicity, undo, redo

**What to build:** Every edit behaves as one reliable unit. A transaction applies all-or-nothing, its inverse is captured, and ⌘Z undoes the most recent not-yet-undone transaction (whoever authored it) by appending its inverse; ⇧⌘Z redoes. A whole drag, a group move, a paste, and a delete-with-edges are each one transaction. Transactions record their author so agent edits can be told apart.

**Blocked by:** 01 (Tracer bullet: one Document end to end)

**Status:** ready-for-agent

- [ ] A transaction whose any operation fails changes nothing and is not logged
- [ ] Undo appends the inverse operations of the latest not-yet-undone transaction, in reverse order; redo reapplies the latest undone one
- [ ] Multi-operation transactions, including multi-remove, undo back to the exact prior Document
- [ ] Dragging a node shows live locally and sends one transaction on release; one ⌘Z reverts the whole drag
- [ ] Transactions carry an author; the Board can show which edits came from an agent
- [ ] Seam-2 tests cover atomicity, undo/redo order, and multi-remove
