# Spec: History slider, Restore and Branches

Status: ready-for-agent

Read first: `GLOSSARY.md` (Log, Log position, Restore, Branch, Named version, Transaction, Undo, View state), `docs/adr/0035-history-is-read-from-the-log-and-branches-are-documents.md`, and the ADRs it builds on: 0002, 0015, 0018, 0021, 0022, 0025.

## Problem Statement

A Document's whole Log is kept, but nothing lets a person look at an earlier state, bring part of it back, or try something out without touching the Document others are working in.

## Solution

1. **History slider.** A slider in the History panel moves through Log positions. The server rebuilds the Document at a position and sends it as plain JSON; the Board shows it read-only. The position is per-Viewer View state.
2. **Restore.** From a Log position, restore the whole Document (with the component versions it used then) or one node (keeping current component versions), as one Transaction that can be undone.
3. **Branch.** From a Log position (or now), make a Branch: a new Document cloned at that position, with `branchedFrom: { document, heads }` in the Document index. Branches form a tree and are switched with a picker beside the slider.
4. **Merge and Update.** Merge a Branch into the Document it came from, or update it from there, after a preview of what changes.
5. **Named versions** (later). Name a Log position; it is marked on the slider.

## User Stories

1. As a designer, I want to drag the History slider back and see my poster as it was an hour ago, without anyone else's Board moving.
2. As a designer, I want the Board to refuse edits while I'm looking back, and offer to restore or branch instead, so I don't edit the past by accident.
3. As a designer, I want to bring back the whole Document as it was, as one undo step.
4. As a designer, I want to bring back one node as it was, without old component code changing every other node of that kind.
5. As a designer, I want to branch my Document to try a different layout while a collaborator keeps working on the original.
6. As a viewer of a shared Document, I want to branch it into my own Account so I can experiment with it.
7. As a designer, I want to see my Document's Branches as a tree and switch between them.
8. As a designer, I want to merge my Branch back and see first what it will change, including where both sides changed the same field.
9. As a designer, I want to pull the original's later changes into my Branch, with the same preview.
10. As an agent, I want to read the Document at a Log position, so I can answer "what changed since yesterday".

## Implementation Decisions

- Past Documents come from `Automerge.view(copy, heads)` on the server, never from inverses in the browser (ADR 0035). The heads for position `n` are the heads of the first `n` changes in `entries()` order; `worker/automerge-storage.js` should expose both "heads at position" and "Document at position". Cache rebuilt Documents every N positions; debounce the slider.
- Restore works out Operations by comparing the current and past plain Documents (or from `Automerge.diff(copy, nowHeads, pastHeads)` mapped onto set/insert/remove), and sends them as one Transaction named `restore to <when>` / `restore <node> to <when>`.
- One-node Restore covers the node's entry in `nodes` and the edges into it; it leaves component versions alone and drops (and reports) fields the current Schema lacks.
- A Branch is made by the Document's Durable Object: clone the copy at the heads (verify with a test that `Automerge.clone(Automerge.view(copy, heads))` keeps the history up to there), create a Document with that copy owned by the person branching, and record `branchedFrom` in the Document index.
- Merge builds the merged Document on the server without saving it, returns `{ before, after, conflicts }`, and applies only on accept. `conflicts` lists fields both sides changed since the branch point.
- Edit access on the Document being changed is enough to merge into it or update it. Anyone who can open a Document can branch it.

## Testing Decisions

- Storage tests: Document at a position equals the Document after applying the first `n` Log entries in a linear Log, and is valid after a merge of two diverged copies.
- Restore tests: whole and one-node Restore produce the past state, are one Transaction, and undo cleanly; one-node Restore keeps the current component version.
- Branch tests: a Branch shares the original's history up to the branch point, and merges back with an Automerge merge.
- Run only the affected test files.

## Out of Scope

- Dropping old history.
- Several versions of one component in a Document.
- Approval flows for merges (pull-request style).
