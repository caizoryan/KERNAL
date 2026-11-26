# 06: Selection, caret movement and overflow

**What to build:** Selection and movement inside Text editing. The editor draws the selection highlight from the layout (one rectangle per line segment, behind nothing: a translucent fill over the render), and supports: drag to select, double-click a word, triple-click a paragraph, ⇧-click to extend; ←/→ by character, ⌥←/⌥→ by word, ↑/↓ by line keeping the caret's x, ⌘←/⌘→ to line ends, ⌘↑/⌘↓ to text ends, ⇧ with any of them to extend; ⌘A selects all the text. While editing, lines that overflow the box draw faded in the editor overlay (from the layout, positioned as if the box were taller) so the caret never disappears; renders and exports still drop them. Spec: decisions 16, 17. ADR 0030.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Selection highlight matches the glyphs on wrapped lines, mixed sizes (taller lines get taller highlights) and in a rotated group
- [ ] All listed mouse gestures and key movements work, including across wraps and newlines; a drag past the box edge keeps extending
- [x] Typing over a selection replaces it; Backspace deletes it
- [ ] Overflowing lines show faded while editing and the caret can move into them; they are absent from the Frame's render and exports
- [x] `offsetAt` handles points left of, right of, above and below the text
- [ ] Verified in the browser

## Comments

### Agent (ticket 06 build)

Built, unit-tested (pure logic) but not yet browser-checked, so the browser box and the mouse/overflow/rotated-group items stay unticked.

- `app/text-editor/editing.js` (pure): `commandForKey` now maps ⌥←/→ (wordLeft/Right), ⌘←/→ (home/end = visual line ends), ⌘↑/↓ (textStart/textEnd), ⌘A / Ctrl+A (selectAll), Ctrl+←/→ (word). ⇧ is not part of the command: `runCommand(state, command, layout, goalX, extend)` moves only the head when `extend`. ←/→ collapse a selection to its edge. ↑ on the first line goes to offset 0 and ↓ on the last to the end (`verticalOffset` itself still returns null there). New: `wordBefore/wordAfter` (letters/digits/`_` are word characters, code-point aware), `wordRange` (double-click: the word, or the run of spaces/punctuation), `paragraphRange` (triple-click, without the newline), `selectionRects(layout, from, to)` (one rect per line; height = tallest segment's ascent above the baseline + 0.25 x its largest font size, since the measure has no descent; a selected newline adds a space's width so an empty line shows), `lineBox`, `overflowLines(bounded, unbounded)` (lines of the unbounded layout whose `start` the bounded layout lacks).
- `app/text-editor/session.js`: selection highlight (`.text-selection` divs, under the caret) and the overflow display (an SVG `.text-overflow` at the Handle's origin, one `<text>` per segment at the line baseline in the segment's own font/size/fill, fill-opacity 0.35) are rebuilt in `redraw`; both live in the Handle wrapper so group transforms apply, and are not part of the Frame render or exports. The caret is hidden while the selection is non-empty (the hidden textarea stays at the head). Mouse: press places the caret and starts a drag (window `pointermove`/`pointerup`/`pointercancel` listeners, so it keeps extending outside the box); ⇧-press extends from the anchor; double press selects a word, triple a paragraph. Clicks are counted in the session (500ms, 5px), as `pointerdown.detail` is 0 in browsers. `press`/`pressing`/focus handling unchanged.
- CSS appended at the end of app/style.css (`.text-selection > div`, `.text-caret[hidden]`, `.text-overflow`).
- Tests added to test/text-editor.test.js (key map, words, ranges, ⇧ extend, line/text ends, typing over a selection, rects incl. mixed sizes/newlines/centred, overflow lines, `offsetAt` outside the text).

Known gaps: dragging after a double/triple click does not extend by word/paragraph; ⌥⌫ / ⌘⌫ (delete word/line) not added; selection rect height is an estimate (0.25em descent); starting to edit with the double-click still puts a caret (does not select the word).

### Coordinator (2026-11-26)

- Browser: faded overflow lines show below a short box in their own styles (mixed 32/48px Times) while editing. 
- Found a race (from 05): the editor module loaded on the first press, so keys sent right after the double-click reached the Board (a stray `nudge` moved t1 x 20 to 19; ⌘A selected every node). Fixed in `core/text-handle.js`: the session module loads when a text node's Handle mounts, and `begin` runs synchronously once it is loaded.
- Still to check in the browser: ⌘A selecting the text, drag and drag past the box, double/triple-click, ⇧ moves, selection highlight in a rotated group. The user started testing the editor by hand at this point.
