# 08: Migration and old-mark capture

**What to build:** Turn the old documents into reference documents. A one-time script converts each kept old document into a Document folder (nodes keyed by id, one node data slot, evaluated values stripped, `canvas`/`pdfCanvas`/`canvasCollector` mapped to Frame). A capture harness runs the old app once, without editing `old/`, and records the marks each kept document produces. A reference-document test runner (seam 1) evaluates each migrated Document and compares its marks; each starts as pending until its ticket ports it.

**Blocked by:** 05 (Evaluation core)

**Status:** done

- [x] Kept documents: `test`, `ghost-new`, `ghost-quads`, `ghost-booklet-tests`, `invasive-quick-print`, `fold-iteration-1`, `fold-iteration-2` (excluded: `ghost-fucked`, `ghost-attempt`, `new-file`)
- [x] Each migrates into a Document folder that the new server opens
- [x] `_data` merges into node data; `create-function`'s stored function is replaced by its name and subgraph
- [x] `lineEditor` and `physariumCanvas` nodes migrate as missing-component nodes
- [x] Captured old marks are stored alongside each reference document
- [x] The old app is run without modifying anything inside `old/`
- [x] The reference test runner lists every reference document as pending

## Comments

- Reference documents live in `reference/<name>/` (`document.json` snapshot plus `old-marks.json`), apart from `documents/`, so editing in the app never changes a reference. The Document service opens them (`createDocumentService({ dir: "reference" })`); copy a folder into `documents/` to open one on the Board.
- Re-run with `node migration/migrate.js path/to/old` (needs Chrome; set `CHROME_PATH` if it isn't at the macOS default). The capture serves `old/` read-only with its own small server, stubs the pdf.js import from esm.sh, and drives headless Chrome over the DevTools protocol, so it needs no extra dependency. Loading alone can leave canvases empty (old bug #9 drops buffers while a document loads), so the harness re-evaluates with the old ⌘↵ (`registery.refreshData`) until the marks stop changing.
- `old-marks.json` holds, per Frame node id, the raw old draw commands that canvas received (`index` too for a `canvasCollector`). `migration/old-marks.js` reads them as new marks for the test: old `Group`s had no transform, so they're flattened, and new groups that don't transform are flattened too. Refine that comparison in ticket 09 if it needs to be stricter.
- Text positions measured by the old app (e.g. `paragraph`) come from headless Chrome's font metrics, which differ slightly from the values saved in the old files (69.354 vs 69.367).
- Evaluated values stripped: collect slots, the value a `read-variable` received, and every key of "ANY"/"COLLECTS" nodes apart from the ones their controls set (`name`, `key`). Other typed slots stay, even when an edge feeds them, since evaluation overrides them anyway.
- Frames swap the old width and height: the old canvases drew pages turned landscape, so the Frame shows the page as it was seen. `pdfCanvas` uses the SVG renderer; a `canvasCollector` keeps its `index`.
- Functions are stored as `functions[name] = { entry, nodes, return }`: the create-function node, the nodes downstream of it in edge order (stopping at return nodes), and the first return node. Ticket 11 can change the shape. `variables` is left empty: create-variable nodes keep their `name`, which ticket 10 can turn into variables.
- `fold`'s `_data.scale` was merged into node data, as this ticket says, but ticket 13 makes it view state.
- Reference tests run as `todo` with the ticket that ports each one. Remove a document's entry from `PENDING` in `test/reference-documents.test.js` when it's ported.
