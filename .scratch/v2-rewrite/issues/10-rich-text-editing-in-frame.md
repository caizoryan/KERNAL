# 10: Baseline text layout and ProseMirror in-frame rich text editing

**What to build:** Build `sdk/text-layout.js` (shared baseline-accurate line breaking and glyph position reporting used by Canvas, SVG, and the text editor) and `sdk/text-editor/` (ProseMirror model/state/transform/history/commands with our own caret, selection, IME composition, and clipboard view in the Frame's Handle layer), plus generic schema-field `reconcile` hooks for `runs` ↔ `text` sync and `@ui-sdk/web` focus scoping so styling Runs in the Inspector or `<ui-color-picker>` keeps the editor active without capture-listener hacks. Port typography components (`core/paragraph`, `core/markdown`, `core/shape-wrap`, `core/path-text`, `core/letter-ring`, `core/letter-rise`, `core/type-grid`, `core/typewriter`).

**Blocked by:** 07: Component SDK core and 10 anchor components

**Status:** done

- [x] `sdk/text-layout.js` is the single source of truth for Canvas, SVG, and caret/selection hit-testing (no duplicate SVG text renderer for overflow)
- [x] Double-clicking a selected `core/text` node in a Frame edits inline over the Frame's real render, commits one Transaction on exit, and supports bold/italic/size/leading/colour Run styling from the Inspector
- [x] `runs` ↔ `text` synchronization runs through a generic schema `reconcile` hook rather than text-specific code inside `engine/edits`
- [x] Typography components port cleanly onto `sdk/text-layout.js` and `sdk/media.js` font loading without `core/ → app/` imports

## Comments

Canvas, SVG, and caret placement share the baseline layout. Chrome verified double-click editing in a Frame, keyboard bold, font-size styling through the Inspector, a single committed edit, and the resulting rendered text. Typography components use the shared font measurement and layout modules.
