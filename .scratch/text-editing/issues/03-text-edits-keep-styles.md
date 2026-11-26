# 03: Plain text edits keep the styles

**What to build:** `text` stays the plain text of a styled node and must never disagree with its Runs. When something writes `text` alone (the Inspector's multiline text field, an agent's `apply_transaction`), apply it to the Runs as a diff: find the changed range, replace only that range, and give inserted text the style of the character before it, so untouched slices keep their styles. Writing `runs` updates `text` to match. While `text` is wired (an edge, Reference or Expression), `runs` is ignored and the incoming string draws in the node's style. The Inspector notes when some slices override a node field (for example "fill: black · 2 slices differ"). Spec: decisions 8–12. ADR 0031.

**Blocked by:** 02

**Status:** resolved

- [x] A pure function `applyTextEdit(runs, newText) -> runs` (common prefix/suffix diff), with tests: insert, delete, replace across a run boundary, edit at either end, empty text
- [x] Editing the Inspector's text field on a styled node keeps styles outside the changed range
- [x] An agent setting only `text` gets the same diff; setting `runs` keeps `text` in sync; setting both is refused unless they agree
- [x] Merging: neighbouring runs with identical styles are joined, and empty runs dropped, after every edit
- [x] Wired `text`: runs are ignored in the mark, and the Inspector shows that the styles are inactive while wired
- [x] Inspector rows for node typography and fill note how many slices override them

## Comments

### Implementation (agent)

- `core/runs.js` (DOM-free): `normalizeRuns(runs)`, `applyTextEdit(runs, newText) -> runs`, `reconcileTextFields(data, fields, { refuse }) -> fields`, `reconcileOperations(document, components, operations) -> operations`, `slicesOverriding(runs, name, value) -> n`, `STYLE_FIELDS`, `runsText`. Empty new text gives `[]` (the node becomes unstyled).
- Reconciliation hooks in at two places: `core/edit-gesture.js` (every Inspector/Board field edit; diffs against the node's data when the gesture began) and `agent/tools.js` applyTransaction (after validation, before `withEdgeOrder`). Agent: a lone `text` or `runs` field write gets the other appended as a second op; both written must agree (else "text and runs disagree"); whole-node/whole-data writes are fixed in place. Writing `runs: []` leaves `text`.
- Wired: `core/evaluate.js` now passes `wired` (the input slots fed by an edge, Reference or Expression, same list as `result.wired`) in the transform's context; `components/text/text.js` ignores runs when `context.wired` includes "text".
- Inspector (`app/inspector.js`): a `.slice-hint` span beside the label ("· 2 slices differ" on fontSize/leading/fontFamily/fill/weight/fontStyle rows; "· inactive while text is wired" on the runs row); tiny rule appended to `app/style.css`.
- Tests: `test/runs.test.js` (12 pass); text-runs, agent-tools, edit-gesture, inspector, library-agent-tools still pass.
- Browser checks for the coordinator: (1) style a text node's slices, edit its Inspector text field mid-string, confirm styles outside the edit survive and typed text takes the preceding style; (2) the "· N slices differ" hint appears next to fill/fontSize etc. and updates; (3) wire `text` from another node (edge, then Reference): mark draws in the node style, runs row shows "· inactive while text is wired".

### Coordinator (2026-11-26)

- Fixed in `applyTextEdit`: the single prefix/suffix diff lost styles when one write made two edits (an agent setting "Hello very bold world!" over "Hello bold world" turned it all plain, since everything between the two edits became one replaced range). It now keeps the common start and diffs the rest character by character (LCS; falls back to prefix/suffix replace when the rest is over 4M cells), so each unchanged stretch keeps its style. Also: text replacing a deleted stretch takes the style of that stretch's first character (as typing over a selection does in ProseMirror), so retyping a bold word keeps it bold; pure insertions still take the style of the character before. Tests updated and added in `test/runs.test.js`; 46 pass across runs, text-runs, agent-tools, edit-gesture.
- Browser checks: the Inspector text field edit keeps the bold red slice and typed text takes the style before it (stored runs checked with get_document); "fill · 1 slice differs" shows; an Expression feeding `text` draws plain in the node's style and the runs row says "inactive while text is wired".
- Not verified live: the agent path with the new diff. The running wrangler dev still serves the worker code from before the fix (the MCP call returned the old result while Node gives the new one); needs a dev-server restart.
- Cosmetic: the slice hints wrap into several lines in the Inspector's narrow label column ("runs · inactive while text is wired").
- Agent path verified live after the dev-server restart (2026-11-26): setting only `text` to "Hello very bold world!" over styled "Hello bold world" stored runs `Hello very ` / `bold` (700, red) / ` world!`.
