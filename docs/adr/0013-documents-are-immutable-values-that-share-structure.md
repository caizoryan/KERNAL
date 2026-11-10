# Documents are immutable values that share structure

A Document is never changed in place. Applying Operations (`core/operations.js`) copies only the containers on each Operation's path, once per Transaction, and reuses everything else by reference. After a Transaction that touches one node, every other node (and `edges`, `ties`, `clusters` when untouched) is the same object as before, and a Document passed in is left exactly as it was, even when the Transaction fails. Values given to `set` and `insert` are still copied on the way in, so a caller mutating its own value later cannot reach the Document. Inverses may hold references into the old Document; that is safe only because Documents are never mutated, so anything that wants to edit one (a test fixture, a gesture) edits a copy.

## Considered Options

- **A Solid store for the Document**: fine-grained reactivity for free, but a store mutates in place, which breaks the evaluator's before/after comparison, fights the confirmed / pending / preview model, makes `structuredClone` in `core/edits.js` throw on proxies, needs a store module `vendor/solid` does not have, and ties the server-side Document to the DOM-side reactive runtime.
- **Deep-copy the whole Document per Transaction** (what `structuredClone` did): simple, but every node and Edge gets a new identity each time, so nothing downstream can tell what changed and a node drag costs in proportion to the size of the Document.
- **Structural sharing**: stays DOM-free, serves the server and the browser alike, keeps ADR 0001 and 0003 intact, and makes the evaluator's `old === node` shortcut work.

## Consequences

Structural sharing alone does not make the Board cheap: `document()` is still one signal, so the Board must read through per-id memos. Tests pass deep-frozen Documents (`test/support/frozen-operations.js`), so an in-place mutation throws instead of passing quietly.
