# 08: Migration and old-mark capture

**What to build:** Turn the old documents into reference documents. A one-time script converts each kept old document into a Document folder (nodes keyed by id, one node data slot, evaluated values stripped, `canvas`/`pdfCanvas`/`canvasCollector` mapped to Frame). A capture harness runs the old app once, without editing `old/`, and records the marks each kept document produces. A reference-document test runner (seam 1) evaluates each migrated Document and compares its marks; each starts as pending until its ticket ports it.

**Blocked by:** 05 (Evaluation core)

**Status:** ready-for-agent

- [ ] Kept documents: `test`, `ghost-new`, `ghost-quads`, `ghost-booklet-tests`, `invasive-quick-print`, `fold-iteration-1`, `fold-iteration-2` (excluded: `ghost-fucked`, `ghost-attempt`, `new-file`)
- [ ] Each migrates into a Document folder that the new server opens
- [ ] `_data` merges into node data; `create-function`'s stored function is replaced by its name and subgraph
- [ ] `lineEditor` and `physariumCanvas` nodes migrate as missing-component nodes
- [ ] Captured old marks are stored alongside each reference document
- [ ] The old app is run without modifying anything inside `old/`
- [ ] The reference test runner lists every reference document as pending
