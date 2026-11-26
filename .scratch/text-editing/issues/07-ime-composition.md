# 07: IME composition

**What to build:** Input methods in Text editing: accents (⌥E then E on macOS, the press-and-hold accent menu), Japanese/Chinese/Korean IMEs, and dictation. The hidden textarea receives `compositionstart`/`compositionupdate`/`compositionend`; while composing, the in-progress text is shown at the caret, underlined, as a live (uncommitted to history) insertion, and replaced by the final text as one ProseMirror transaction on `compositionend`. The hidden textarea is positioned at the caret on screen, so the IME's candidate window opens next to the text. Spec: decision 14. ADR 0030.

**Blocked by:** 05

**Status:** resolved

- [ ] Press-and-hold accent menu and ⌥E-style dead keys insert the right character
- [ ] Japanese IME (macOS Kotoeri or Google): composition shows underlined at the caret; the candidate window sits by the caret; committing inserts the text as one undo step; Esc during composition cancels the composition, not the editing
- [ ] Composing over a selection replaces it
- [x] Keys pressed during composition (Enter, arrows) go to the IME, not to the editor's commands
- [ ] Verified in Chrome and Safari

## Comments

### Agent (ticket 07 build)

Built and unit-tested (pure logic); NOT browser- or IME-checked, so the checklist stays unticked (needs a person).

- `app/text-editor/editing.js` (pure): `composeOver(base, text)` -> `{ state, range }` (text inserted over the selection/at the caret of the pre-composition `base`; `range` = offsets to underline, null when empty), `commitComposition(base, text)` (one `insertText` transaction from `base`; empty -> `base`), `replacePrevious(state, text)` (for `insertReplacementText`: drops the previous character, surrogate-aware, then inserts).
- `app/text-editor/session.js`: `compositionstart` stores `base = state`; `compositionupdate` (and `input` while composing) render `composeOver(base, text)` as a live edit with `span` underlined (`.text-composition` rects from `selectionRects`, under the caret); `compositionend` commits once from `base` (so one undo step) and clears the textarea; empty/cancelled restores `base`. `press` returns before running any command when `composing || event.isComposing || keyCode === 229` (still stopPropagation, no preventDefault), so Enter/arrows/Backspace/Esc go to the IME and Esc doesn't leave editing. The textarea gets `font-size` = line height in points (follows the caret already). Safari: an `input` after `compositionend` (inputType `insertCompositionText` / isComposing) is ignored; the textarea is cleared on end. `insertReplacementText` inputs call `replacePrevious`. A pointerdown during composition commits it first. Leaving mid-composition commits what is showing.
- CSS appended at the end of app/style.css (`.text-composition > div`).
- Tests: 3 added to test/text-editor.test.js; text-editor + text-editor-model: 34 pass.

### Coordinator (2026-11-26)

- Simulated in Chrome with dispatched CompositionEvents (scratch Document "ime-test"): the provisional text is underlined (one `.text-composition` rect) and live; Esc with `isComposing`/keyCode 229 doesn't leave editing; compositionend "漢" is one undo step (⌘Z moves the caret back one em, ⇧⌘Z restores); leaving commits `text: "Hello world漢"`.
- Resolved with the real-IME items left for the person: dead keys (⌥E E), the press-and-hold accent menu, Kotoeri/Google Japanese candidate window placement, Safari's event order. These remain unticked above.
