# 11: Reference: `ghost-quads` and `ghost-booklet-tests`

**What to build:** Functions become an Evaluation concept: a named subgraph up to a return node, evaluated as a nested evaluation per call with its own inputs. Port the components `ghost-quads` uses; `ghost-booklet-tests` adds none and should pass too.

**Blocked by:** 10 (Reference: `ghost-new`)

**Status:** ready-for-agent

- [ ] Functions are stored as name plus subgraph, survive save and reload, and can be applied many times with different inputs
- [ ] `create-function`, `apply-function` and `return` are thin components over the evaluation concept
- [ ] Ported: `booklet`, `quad-grid`, `group`, `rect`, `ObjectCollect`, `ObjectGet`
- [ ] Seam-1 tests cover functions (multiple calls, different inputs, recursion guarded as a cycle)
- [ ] The `ghost-quads` and `ghost-booklet-tests` reference tests pass
