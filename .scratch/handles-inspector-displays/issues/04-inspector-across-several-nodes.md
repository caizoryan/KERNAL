# 04: Inspector across several nodes

**What to build:** With several nodes selected, each field (matched on name plus kind) appears once in the Inspector, with one row per distinct value. Each row is linked to the nodes holding that value, and editing it changes all of them as one Transaction. Fields only some nodes have still appear, linked to just those nodes. Wired and unwired nodes never share a row; wired rows are read-only. The editor's range, step and options come from the first node's field. The grouping is a DOM-free function from Document, components, selection and evaluation results to Inspector entries; the row edit is a DOM-free edit that sets one field on several nodes. Spec: `.scratch/handles-inspector-displays/spec.md`.

**Blocked by:** 03

**Status:** resolved

- [x] Circle and rect with different fills: `fill` appears once with two rows, each linked to one node
- [x] Two circles with the same fill and a rect with another: two rows, one linked to both circles
- [x] A circle's `radius` appears linked only to the circle
- [x] A field named the same but of a different kind stays a separate entry
- [x] A field wired on one node and not another shows a read-only row and an editable row
- [x] Editing a row changes every linked node in one Transaction that applies and undoes together
- [x] Node `--test` tests cover the grouping and the multi-node edit; the browser check edits a shared row

## Answer

Implemented on branch `handles-inspector-displays`.
