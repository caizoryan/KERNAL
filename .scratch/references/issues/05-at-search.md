# 05: The `@` search

**What to build:** Pressing `@` in a field's text opens a search in place of the field, using what's typed after `@` as its query. The same search opens from an `@` button on Controls without text entry (colour, slider) and from clicking a source chip. It lists nodes, matched by id; choosing a node lists its outputs whose kind matches the input's kind, and a node is never picked without an output. Enter on an output makes one Transaction: a `connect` with `reference: true`, replacing the input's edge. Escape closes the search and puts the caret back in the field with `@` and the query still typed as plain text (from a button or chip, Escape just closes it). Text is never turned into a Reference by itself. Variables in the search are ticket 06. Spec: `.scratch/references/spec.md` (decisions 6, 7, 13, 14, "Inspector").

**Blocked by:** 04

**Status:** resolved

- [x] `@` in a number or string field opens the search; typing filters nodes
- [x] Only outputs of the input's kind are offered
- [x] Enter makes a Reference into that input, replacing any edge already there, in one undoable step
- [x] Escape leaves `@query` typed in the field; committing it stores that plain string
- [x] The `@` button on a colour Control and clicking a chip open the same search

**Notes:** `core/reference-search.js` (matching, `pickReference` Transaction, `escapeText`) with `test/reference-search.test.js`; `app/reference-search.js` is the search UI, wired into `app/inspector.js` rows (`@` keydown in number/string fields, `@` button on other kinds, chip click). Keyboard events are stopped inside the search. Only inputs declared on the component are searchable (not ANY nodes). Variables are ticket 06; collecting-row `replacing` is supported in core but the Inspector has no per-edge rows until ticket 08. A number field turns to text on Escape so it can hold `@query`, and reverts (restoring the value) on blur unless the text is a valid number; a number field never commits `@text`. Checked by hand in a browser (open, filter, node then output, Escape, chip, colour button) using synthetic `@` keydown, as the automation tool types without key events; a real keyboard `@` was not exercised.
