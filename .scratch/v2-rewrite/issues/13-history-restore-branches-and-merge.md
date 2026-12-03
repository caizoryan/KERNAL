# 13: History timeline, Restore, Branches, and Merge preview

**What to build:** Deliver ADR 0035 end-to-end on the clean Automerge document engine: reconstruct read-only Documents at any Log position (`Automerge.view`), render the History slider (`<ui-timeline>`) + Named Versions bookmarks, support whole-Document and single-node Restore as new undoable Transactions (reading fields/inputs from stored component version manifests with zero `acorn` parsing), create/switch Branches as separate D1-tracked Documents, and show a diff/conflict Merge/Update preview (`<ui-dialog>`) before landing Automerge merges.

**Blocked by:** 03: Automerge document engine, DocumentObject DO, and live WebSocket room, 04: Content-addressed component versions, VFS Library DO, and Trust, 05: Board, Inspector, unified Renderers, and @ui-sdk/web shell, 12: Accounts, sharing, pages, and direct MCP server

**Status:** done

- [x] Scrubbing the History slider loads past Document states in read-only mode per viewer without disturbing collaborators, and renders using the component versions pinned at that Log position
- [x] Whole-Document and single-node Restore apply diffs as a single new undoable Transaction, using stored Version manifests to drop obsolete fields cleanly
- [x] Branching creates a linked Document sharing Automerge history up to the chosen Log position; Branch tree metadata lives in unified D1 (same recursive SQL query locally and in the cloud)
- [x] Merge into original and Update from original display node, edge, component-version, and field-conflict previews in a `<ui-dialog>` before committing

## Comments

Chrome verified scrubbing into read-only History, opening a named version, and returning to Live. The local Worker created a Branch from a past position and showed a field conflict before accepting Merge. Engine tests verify reload, undoable Restore with obsolete fields dropped, pinned bookmark heads, and stale merge preview rejection.
