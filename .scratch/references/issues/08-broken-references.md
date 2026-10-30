# 08: Broken and mismatched References

**What to build:** A Reference may name a node or Variable that doesn't exist (ADR 0011). Deleting a node removes its drawn edges and every edge into it, but leaves References from it in place. A Reference is live only if its source exists and its kind matches the input's kind; one that isn't live is treated like a muted edge (the input falls back to node data and isn't listed as wired), and evaluation reports it with a reason, `missing` or `kind`. Its chip and its port marker are red, with the reason on hover. It works again as soon as a source of that name exists: undo, paste, or renaming another node to that name. Spec: `.scratch/references/spec.md` (decisions 7, 11, "Evaluation", "Copy, paste, delete").

**Blocked by:** 02, 04

**Status:** resolved

- [x] Deleting a referenced node leaves its References, red, with the inputs back on their own values
- [x] Undoing the delete makes them live again
- [x] Renaming another node to the missing name makes them live
- [x] A Reference whose source output kind no longer matches shows `kind` and is ignored
- [x] Node `--test` tests cover live/broken evaluation, the reasons, and removeNodes keeping References

**Notes:** `brokenReferences` in core/evaluate.js; broken Reference edges drop out of evaluation like muted ones and each target node's result carries `broken: [{ edge, input, reason }]` (`missing` for an absent node or undeclared output, `kind` for a mismatch). `removeNodes`/`removeSelection` keep References from the removed node. Board skips undrawable edges (routes, ties, marquee), the `@` marker is blue when live and red with the reason on hover when broken; the Inspector shows a red chip above the input's own Control (rows carry `broken`). Variable References (`from.variable`) are left to ticket 06 and not reported. Tests in test/broken-references.test.js. Not checked by hand in the browser (marker/chip CSS, Board with a dangling edge).
