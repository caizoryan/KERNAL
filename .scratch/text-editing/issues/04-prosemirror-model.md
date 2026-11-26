# 04: Vendor ProseMirror's model and convert Runs to and from it

**What to build:** Vendor `prosemirror-model`, `prosemirror-state`, `prosemirror-transform`, `prosemirror-history`, `prosemirror-commands` and `prosemirror-keymap` as ES modules under `vendor/` (no build step, ADR 0004; one copy of each, so `instanceof` checks between packages hold, the problem canvas-pi worked around with esm.sh pins). No `prosemirror-view`. Define the text editor's schema: a doc of paragraphs (one per `\n`-separated line of `text`), text nodes, and one mark per Run property (`weight`, `fontStyle`, `fill`, `fontFamily`, `fontSize`, `leading`), each with its value as an attribute. Write lossless conversions between Runs and a ProseMirror doc, and between a ProseMirror position and a source offset in `text`. Loaded only when editing starts, never by renderers. Spec: decision 13. ADR 0030.

**Blocked by:** 02

**Status:** resolved

- [x] Vendored files with their versions and licences recorded (as other `vendor/` packages are); loading them in the browser shows a single copy of the model classes
- [x] `runsToDoc(runs | text)` and `docToRuns(doc)` round-trip any Runs exactly (after 03's merging), including newlines, empty paragraphs, and runs that span a newline
- [x] `posToOffset(doc, pos)` and `offsetToPos(doc, offset)` are inverse for every offset
- [x] Node tests for the conversions and position mapping, importing the vendored modules directly
- [x] Nothing under `app/renderers/` imports ProseMirror

## Comments
- Vendored (agent, 2026-11-26): `vendor/prosemirror/` holds prosemirror-model 1.25.13, -state 1.4.4, -transform 1.12.7, -history 1.5.2, -commands 1.7.2, -keymap 1.2.3, plus orderedmap 2.1.1, rope-sequence 1.3.4, w3c-keyname 2.2.8, one file each (`<package>.js`), MIT licences as `LICENSE-<package>`, versions in `vendor/prosemirror/README.md`. Bare imports rewritten to sibling relative paths, so no import map and one copy of each module (browser and Node alike). package.json untouched. The first checklist item's browser half (single copy of the model classes) is for the coordinator: import `/vendor/prosemirror/prosemirror-model.js` and `/vendor/prosemirror/prosemirror-state.js` and `/app/text-editor/model.js` and check `runsToDoc("a") instanceof (await import("/vendor/prosemirror/prosemirror-model.js")).Node` and that network shows each prosemirror file once.
- Module `app/text-editor/model.js`: `schema` (doc > paragraph+ > text*; marks `weight, fontStyle, fill, fontFamily, fontSize, leading`, each `{ value }`, same type excludes), `RUN_PROPS`, `runsToDoc(runsOrText)`, `docToRuns(doc)`, `posToOffset(doc, pos)`, `offsetToPos(doc, offset)`. Positions between paragraphs map to the start of the next paragraph (end of text after the last); `offsetToPos` clamps and always returns a position inside a paragraph.
- Newline style rule: the "\n" between paragraphs takes the style of the text before it (merged into the preceding run; unstyled before any text). Runs round-trip exactly except where a style change falls exactly on a "\n" (it moves to the next character), since PM paragraphs carry no style for the break. Empty runs are dropped and identical neighbours merged, `{ text }` only with defined style keys.
- Tests: `test/text-editor-model.test.js` (10 pass), including a transaction/toggleMark/undo/redo test on the vendored copies and a check that `app/renderers/` never mentions prosemirror or text-editor.
- Browser check (coordinator, 2026-11-26): `runsToDoc(...) instanceof` the vendored model's `Node` is true; an insertText transaction after bold "world" gives runs `[{text:"hello "},{text:"world!",weight:700}]`. Note: wrangler dev needed a restart before it served the new folders `vendor/prosemirror/` and `app/text-editor/`.
