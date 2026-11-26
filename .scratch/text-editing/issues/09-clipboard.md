# 09: Copy, cut and paste with styles

**What to build:** Clipboard in Text editing. Copy and cut write plain text plus the selection's Runs as `application/x-local-publisher-runs` (JSON). Pasting that type into another text node (or the same one) inserts the runs with their styles; pasting anything else inserts plain text in the style at the caret, with `\r\n` normalised to `\n`. Copying a whole node on the Board (not editing) is unaffected. Spec: decision 19.

**Blocked by:** 06

**Status:** ready-for-agent

- [ ] ⌘C, ⌘X, ⌘V work inside the editor, through the hidden textarea's clipboard events
- [ ] Styled copy from one text node pastes with styles into another, including across browser tabs of the app
- [ ] Paste from another app is plain, in the style at the caret; HTML on the clipboard is ignored
- [x] Pasted run properties (tested: insertRuns) equal to the target node's fields become no override
- [ ] Board copy/paste of nodes still works while not editing, and doesn't fire while editing
- [ ] Verified in the browser

## Comments

- Implemented (agent): editing.js `sliceRuns`, `selectionClip`, `insertRuns(state, runs, base)` (open Slice via `replaceSelection`, one transaction, props equal to `base` dropped); session.js `copy`/`cut`/`paste` listeners on the hidden textarea (preventDefault + stopPropagation, so no `input` event and the Board's window-level node copy/paste never sees them). Cut = backspace command on the selection. Runs paste needs `application/x-local-publisher-runs` valid per `runsError`; else `text/plain` via `type`. Node tests added to test/text-editor.test.js. Browser checks not yet done (left unticked).
