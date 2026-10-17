# 11: Reference: `ghost-quads` and `ghost-booklet-tests`

**What to build:** Functions become an Evaluation concept: a named subgraph up to a return node, evaluated as a nested evaluation per call with its own inputs. Port the components `ghost-quads` uses; `ghost-booklet-tests` adds none and should pass too.

**Blocked by:** 10 (Reference: `ghost-new`)

**Status:** done

- [x] Functions are stored as name plus subgraph, survive save and reload, and can be applied many times with different inputs
- [x] `create-function`, `apply-function` and `return` are thin components over the evaluation concept
- [x] Ported: `booklet`, `quad-grid`, `group`, `rect`, `ObjectCollect`, `ObjectGet`
- [x] Seam-1 tests cover functions (multiple calls, different inputs, recursion guarded as a cycle)
- [x] The `ghost-quads` and `ghost-booklet-tests` reference tests pass

## Comments

- Implemented 2026-10-17. Stored function subgraphs evaluate independently per call, support nesting, and invalidate callers when edited. Recursion and malformed definitions are contained as node errors. Both reference documents match their captured Frames.
- Validation: all seven reference documents (78 Frames) pass with no pending tests; the complete suite passes 71 tests.
