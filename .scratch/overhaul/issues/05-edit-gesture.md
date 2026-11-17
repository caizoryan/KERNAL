# 05: One edit gesture for node data

**What to build:** The rule for editing node data in a gesture is written five times: decide once, when the gesture starts, whether each field is a `set` or an `insert`; preview live values; commit one named Transaction on release. The copies are `editor.editFor` (`app/board.js:273`), `editor.editMany` (`app/board.js:286`, over `operationsFor` in `core/handles.js:62`), `fieldEdits.edit` (`app/board.js:1254`), `fieldEdits.editFields` (`app/board.js:1267`) and the Inspector's `editRow` (`app/inspector.js:150`, over `setField` in `core/inspector.js:106`). Each keeps its own "decided once" memory, and none of that gesture state is tested. Build one DOM-free module in `core/` that owns a node-data edit from its first live value to its committed Transaction, and replace the five copies with it. It hands out the same `(fields, live)` functions Displays and Handles already call, so ADR 0008's contract and every Component stay as they are. Spec: `.scratch/overhaul/spec.md` (Phase 1, architecture candidate 1).

**Blocked by:** None (can start immediately)

**Status:** done (hand checks approved 2026-11-10)

- [x] Set or insert is decided once per gesture and per field, from the Document as it was before the gesture's own previews, and forgotten when the gesture ends
- [x] One node or many: a group move or a nudge over several nodes previews together and commits as one Transaction (ADR 0012)
- [x] Live values call `preview`; the final value calls `transact` once, with the same Transaction names as today (`set x and y`, `move a`, `move 3 nodes`, `nudge`, a caller's own name)
- [x] Extra Operations given by the caller join the same Transaction (a rename moving the Edges that leave a renamed output)
- [x] A gesture that ends having changed nothing clears the preview and commits nothing (the Inspector's behaviour today)
- [x] The Inspector's rule holds: editing a row changes every selected node holding that row's value, judged from the Document as it was when the gesture began
- [x] Node tests drive the module with fake `preview` and `transact` and cover each point above
- [x] The five copies are gone; `operationsFor` and `setField` are removed or become private to the module, with their tests moved to its interface
- [x] Checked by hand in the Board: a Control scrub, a Display drag, a Handle drag in a Frame, a group move, a nudge run and an Inspector row over several nodes each give one undo step

## Comments

2026-11-09: Built `core/edit-gesture.js` (`editGesture({document, preview, transact})` → `node(id)`, `node(id).field`, `nodes(name?)`, `row(field)`), tested in `test/edit-gesture.test.js` (10 tests). The four Board copies and the Inspector's `editRow` now use it; `operationsFor` and `setField` are removed (their tests moved to the module's interface). Set or insert is judged from the Document at the gesture's first call, for the whole gesture. Behaviour change: a gesture ending with no Operations now clears the preview and commits nothing everywhere (before, only the Inspector did); a node missing from the Document is skipped rather than throwing. The by-hand Board check is NOT done: needs a human.
