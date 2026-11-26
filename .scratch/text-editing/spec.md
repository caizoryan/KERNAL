# Text editing on the Frame

Status: ready-for-agent

Double-clicking a selected text node in a Frame edits its text in place. What you edit is drawn by the Frame's own text layout, so it looks exactly like the render (canvas, SVG and exports), with a caret, selection, IME, clipboard and undo. Slices of the text can be styled: weight, italic, fill, font family, font size and leading. Ships as one piece.

Decided in a grilling session on 2026-11-26. See ADR 0030 (editor: ProseMirror's model, our view) and ADR 0031 (Runs and baseline layout).

## Decisions

### Layout (shared by every renderer and the editor)

1. **One layout, baseline-based.** `app/renderers/text-layout.js` returns lines whose glyph runs carry an x, a **baseline** y and their source offsets. Canvas draws with `textBaseline = "alphabetic"`, SVG writes `y` at the baseline with no `dominant-baseline`. This removes today's canvas/SVG gap (canvas draws at the em-box top, SVG at the font's ascent: 0.13em apart in Times).
2. **First baseline** = `y` + the largest em-box ascent among the first line's slices. For a single-size node that is where canvas puts it today, so canvas renders and PNG/JPEG exports don't move; SVG Frames move up by the ascent difference.
3. **Next baselines**: each line sits below the one above by the largest leading among its slices. A slice without its own leading uses the node's `leading` (default: node `fontSize`). Leading is in points, as now.
4. **Every character is kept.** Runs of spaces are drawn as typed (today they collapse to one). A space where a line wraps isn't drawn but keeps a caret position at the line's end. Every source offset has a caret position.
5. **Wrapping** happens at spaces, measuring each slice in its own font. A word wider than the box stays on its own line, overflowing (as now). Lines that start below the box are dropped from renders and exports (as now).
6. **Outside a browser** (tests), ascent is estimated at 0.8em alongside the existing half-em width estimate.

### Runs (styled slices)

7. **Runs live in node data**: `runs: [{ text, weight?, fontStyle?, fill?, fontFamily?, fontSize?, leading? }]`, plain JSON, independent of ProseMirror. A run stores only what differs from the node; missing properties come from the node's fields.
8. **Node fields stay the defaults.** Changing the node's `fill` (out of editing) changes only slices without their own fill. The Inspector shows the node value and notes when some slices differ.
9. **`text` stays.** Unstyled nodes keep only `text`. The text mark carries `runs` when the node has any. `text` is always the plain concatenation of the runs, kept in sync on every edit.
10. **Wired text isn't editable.** If `text` is fed by an edge, Reference or Expression, double-click does nothing but briefly note where it comes from (`@source`). Its runs are ignored while it's wired, so the incoming string draws in the node's style.
11. **The Inspector's `text` field** shows the plain text. Editing it replaces only the changed range (a diff), so untouched slices keep their styles; inserted text takes the style of the character before it.
12. **Agents**: `runs` is a schema field of kind `"runs"`. `apply_transaction` sets it like any field and `get_document` shows it. Setting `text` alone keeps working and drops styles only where the text changed (the same diff as 11).

### The editor

13. **Model**: ProseMirror's model, state, transform, history and commands, vendored as ES modules (ADR 0004). No `prosemirror-view`. A schema with one node type per paragraph and a mark per run property. Runs ↔ ProseMirror doc converts losslessly.
14. **Input**: a hidden textarea, focused while editing, receives keys, IME composition and clipboard events. They become ProseMirror transactions. IME composition text is drawn underlined at the caret while composing.
15. **Drawing**: the editor is mounted in the text node's Handle layer (so it follows group transforms and Frame zoom, ADR 0027). It draws the caret and selection highlight from the layout's line and glyph positions. The text itself is the Frame's real render, which updates live underneath.
16. **Overflow**: while editing, lines below the box draw faded in the editor overlay so the caret never disappears. Renders and exports still drop them.
17. **Gestures inside the editor**: click places the caret; drag selects; double-click selects a word, triple-click a paragraph; ⇧-click extends; arrows, ⌥-arrows (word), ⌘-arrows (line and text ends), ⇧ with any of them extends; ⌘A selects all the text. ⌘B / ⌘I toggle weight 700 and italic on the selection.
18. **Styling the selection**: while editing, the Inspector's fontSize, leading, fill, fontFamily, weight and fontStyle rows show the selected range's values (a mixed range shows one row per distinct value, as multi-select does) and setting them styles the range. With a collapsed caret they set the style for the next typed text. Out of editing they set the node, as now.
19. **Clipboard**: copy writes plain text plus the runs as app-specific data (`application/x-local-publisher-runs`). Pasting runs from another text node keeps their styles; anything else pastes plain in the style at the caret.

### Entering, leaving, and the Document

20. **Enter** by double-clicking a selected text node (caret where you clicked), or pressing Enter with it selected (caret at the end). Text inside a group: the first double-click enters the group and selects the text (as now), the next one edits.
21. **Leave** with Esc or a click outside the box. The text node stays selected. While editing, Board and Frame shortcuts (arrow nudge, Delete, Esc for the parent level, ⌥-drag duplicate) don't fire.
22. **Commits**: each change is a live edit (`edit(fields, true)`), so every Frame and the Inspector follow as you type. Leaving makes one Transaction (`edit text`) holding the final `text` and `runs`. ⌘Z inside the editor walks ProseMirror's history; after leaving, ⌘Z undoes the whole session (ADR 0021).
23. **Conflicts**: while you edit you see your own text. Your commit on leaving replaces any change someone else (another tab, an agent) made to the node's `text`/`runs` meanwhile. Their change stays in the log.
24. **Renderers**: canvas draws each glyph run with its own font and fill. SVG writes one `<text>` per line with a `<tspan>` per run (its own `x`, font and fill). Both draw at the layout's baselines.

## Out of scope

- Live collaborative merging of concurrent edits (ProseMirror step mapping, a step format in the Document).
- Paragraph-level styles per paragraph (align stays per node), lists, links, underline, letter-spacing.
- Styling wired text.
- Embedding fonts in exported SVG (an exported `.svg` names its fonts but doesn't carry them).

## Testing

- Layout: per-character caret positions for spaces, wraps and newlines; mixed sizes on one line share a baseline; leading rule (largest in the line); first baseline for one size matches today's canvas output.
- Canvas and SVG place the same text at the same baseline (compare glyph bounding boxes in the browser).
- Runs ↔ ProseMirror doc round trip; Inspector/agent `text` diff keeps styles outside the changed range.
- Editor: typing, IME composition, selection gestures, ⌘B/⌘I, Inspector styling of a range, copy/paste between text nodes, one Transaction per session and one undo step.
