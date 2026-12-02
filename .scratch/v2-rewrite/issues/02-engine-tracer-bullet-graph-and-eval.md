# 02: Engine tracer bullet — operations, 2-kind edges, expressions, and compiled evaluator

**What to build:** Build the pure, DOM-free `engine/` core around the simplified v2 Document schema (nodes, 2-kind edges, pinned component versions, named versions; no Variables, no Ties, `owner/name` component IDs only). Implement structural-sharing immutable transactions, the Expression parser/evaluator/reference-rewriter (supporting `@node.output`, `#node.field`, literals, math/colour functions, and bare `=@node.marks` pass-through), the 2-stage compiled graph IR (`CompiledGraph`) with adjacency lists, topological order, cycle isolation, and `evaluateGraph` with early cut-off, plus graph edits (`remapGraph`, `idAllocator`, `replaceInputEdges`, `toggleFlag`), Container membership, and View state (`graph`/`tune` modes and independent filter toggles, no `pinned` layer).

**Blocked by:** 01: Worktree scaffold, zero-build vendors, and Worker bindings

**Status:** done

- [x] Applying transactions leaves input Documents unmutated via structural sharing, computes inverses for undo, and shares one operation-applier contract usable on Automerge drafts
- [x] `edge.from` accepts only `{ node, output }` or `{ expression }`; broken Expressions fall back to node data (`syntax`, `missing`, `kind`, `value`) and reconnect automatically when a referenced node is created or renamed
- [x] Compiling topology once into `CompiledGraph` allows data-only edits and Clock ticks to evaluate without re-sorting edges or rebuilding adjacency maps, and skips downstream nodes via early cut-off when outputs are unchanged
- [x] `remapGraph` and `idAllocator` prevent duplicate IDs during paste/duplicate/group operations and rewrite Expressions inside unaffected nodes when sources are renamed, replaced, or merged
- [x] Pure unit tests verify transactions, Expressions, compiled graph evaluation, early cut-off, Containers, and View state transitions against deep-frozen Documents

## Comments

- Implemented `engine/` (operations, expression, graph, evaluate, edits, containers, edge-order, view-state, colour, index). Tests: `node --test test/engine/` (39 pass).
- Op-applier contract: `applyOperation(root, op, { mutable, fresh })` / `applyOperations(root, ops, { mutable })` -> `{ document, inverse }`. Immutable by default (structural sharing); `mutable: true` edits a draft (e.g. Automerge `change()` proxy) in place with plain writes/splice and returns JSON-snapshot inverses.
- Components: a schema field is both a data field and an input (`{ kind, default, collect }`); `transform(inputs, data, ctx)` gets only wired values in `inputs`.
- `topologyChanged(prevDoc, nextDoc, prevComponents, nextComponents)` and `recompile(compiled, prevDoc, nextDoc, components)` gate recompilation.
