# 02: Applying Operations shares structure

**What to build:** `applyWithInverse` (`core/operations.js:10`) deep-copies the whole Document with `structuredClone` for every Transaction and every preview, so every node and Edge gets a new identity each time. Change it to copy only the containers on each Operation's path and reuse everything else by reference. The two exported functions keep their names and arguments; their interface gains a guarantee: anything not on an Operation's path keeps its identity, and a Document passed in is never mutated. Record the decision as ADR 0013, "Documents are immutable values that share structure" (structural sharing chosen over a Solid store; reasons in `.scratch/overhaul/spec.md`, Phase 1). Spec: `.scratch/overhaul/spec.md` (Phase 1).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] After a Transaction that touches one node, every other node, and `edges`, `ties` and `clusters` when untouched, are `===` to the originals
- [x] The touched node, `nodes` and the root are new objects; untouched fields of the touched node's data keep their identity
- [x] A container is copied at most once per Transaction, however many Operations pass through it
- [x] A Transaction with a failing Operation throws and leaves the input Document exactly as it was (all-or-nothing, as today)
- [x] Inverses still restore the exact prior Document, including array inserts and removes (`test/transactions.test.js` passes unchanged)
- [x] Values given to `set` and `insert` are still copied on the way in, so a caller mutating its own value later cannot change the Document
- [x] New tests cover the identity guarantees; test helpers deep-freeze the Documents they pass in, and the whole suite passes with that on
- [x] Any code found mutating a Document in place (in `core/`, `app/`, `server/`, `components/`) is fixed or listed under Comments
- [x] ADR 0013 is written in `docs/adr/`

**Notes:** `server/document-service.js:37` and `:25`, `app/channel.js:43` and `:100`, and `core/edits.js:456` are the callers. Inverse values may now be references into the old Document; that is safe only because Documents are never mutated.

## Comments

- Implemented in `core/operations.js`: the root is shallow-copied, then each container on an Operation's path is copied the first time it is reached (tracked in a per-call `WeakSet`); later Operations in the same Transaction change that copy in place. Failure leaves the input untouched because nothing but copies is written.
- Tests: `test/operations.test.js` (identity guarantees, once-per-Transaction, all-or-nothing, inverses, copy-on-the-way-in). `test/support/frozen-operations.js` is a drop-in for `core/operations.js` that deep-freezes the Document passed in; the edits, rename, inspector, broken-references, keyframes, reference-edges, reference-search and ties tests import it.
- The freeze exposed one aliasing hazard: `test/broken-references.test.js` edited the result of `applyTransaction` in place, which now shares structure with its input. Fixed with `structuredClone` in the test's `withoutR`.
- Audit of `core/` (except the files in flight), `server/`, `components/` and `app/channel.js` found no code mutating a Document in place. `core/edits.js` only builds Operation arrays and clones what it embeds.
- Not audited (owned by other tickets): `core/evaluate.js`, `core/handles.js`, `core/inspector.js`, `app/board.js`, `app/inspector.js`, the new edit-gesture module. Their code was not read for mutation.
