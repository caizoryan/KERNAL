---
status: proposed
---

# History is read from the Log, Restore is a new Transaction, and a Branch is its own Document

Every Transaction is one Automerge change whose message is its whole Log entry (ADR 0015, `worker/automerge-storage.js`), and `Automerge.save` keeps every change, so each Document already holds its full history. Component versions are never deleted and a Document holds the ones it uses (ADR 0018), so a past state still runs with its own code. History needs no new storage, only three ways of using what is there.

## Looking back

A position on the History slider is a Log position: an index into `entries()`, whose order is a topological order of the changes. Every prefix of that order is a set of changes closed under their dependencies, so every position is a real Document the server can rebuild with `Automerge.view(copy, heads)` and send as plain JSON (ADR 0025: the browser never holds Automerge).

- Past Documents are rebuilt from the copy, never by applying inverses backward in the browser: an inverse was recorded against its author's server at the time, and after a merge the inverses in merged order can drift from the real state.
- The slider position is per-Viewer View state (ADR 0002); scrubbing never moves anyone else's Board.
- While looking back the Board is read-only. An edit offers **Restore** or **Branch from here**. ⌘Z does nothing.
- A position inside merged offline work may show a state nobody saw (interleaved edits). That is accepted and marked on the slider.
- Bitmaps (ADR 0009) are evaluated again, not stored: a component that draws randomly or from the time looks different than it did.

## Restore

Automerge cannot take changes back out (ADR 0022), so Restore never rewinds. It works out the Operations that turn the current Document into the past one and applies them as one Transaction ("restore to …"). It is undone like any Transaction (ADR 0021) and merges with collaborators like any other edit.

- **Whole Document**: restores nodes, edges, Variables, Functions and the component versions in use then.
- **One node**: restores that node's data and the edges into it, but keeps the Document's current component version, since a Document holds one version of each component (ADR 0018) and restoring it would change every other node of that kind. Fields the current version's Schema no longer has are dropped and reported.

## Branch

A Branch is a separate Document, made by cloning the original's copy at a Log position, so it shares the original's history up to there. The Document index records `branchedFrom: { document, heads }`.

- It has its own id, name, Owner and sharing, and syncs and copies to Local servers like any Document (ADRs 0016, 0022). Switching Branch is navigation (ADR 0007).
- Anyone who can open a Document can branch it; the Branch belongs to whoever made it. Its component code comes with it (ADR 0018); running it still asks first (ADR 0023).
- Branches form a tree: a Branch of a Branch points at its parent.
- A Branch keeps its own name; renaming the original doesn't rename it. The picker shows the original's name beside it.
- Deleting the original leaves its Branches whole: `branchedFrom` then points at nothing, and the picker says so.
- **Merge into original** and **Update from original** are Automerge merges (the copies share history), but never silent: the server builds the merged Document, the person sees what it changes (nodes, edges, component versions, and where both sides changed one field), and accepts before it lands. Edit access on the Document being changed is enough.

## Considered Options

- **Branches inside one Automerge document as separate heads**: impossible to keep; a Document's state is always its heads merged, so the next sync folds the Branch back in.
- **Branches as subtrees of one Document** (`branches: { main, experiment }`): no shared history to merge with, every Operation path and the evaluator learn which Branch they're in, one Document grows with every Branch, and one Branch can't be shared alone.
- **Restore by rewinding the Log**: Automerge can't, and rewinding would drop collaborators' later work.
- **Partial Restore takes the old component version too**: changes every other node of that component; surprising for "put this node back".
- **Rebuild past states in the browser from inverses**: no server round trip, but wrong after merges (see Looking back).

## Consequences

- Merging can land states Automerge resolved field by field: two Branches adding a node of the same id keep one, and one node moved on both sides can take x from one and y from the other. The merge preview exists to catch these.
- History only grows. Dropping old history would mean starting a fresh copy, which loses the shared history with its Branches. Not addressed yet.
