---
status: accepted
---

# Text is edited with ProseMirror's model and our own view

Double-clicking a selected text node in a Frame edits it in place, and what you edit must look exactly like the render. The Frame lays text out itself (`app/renderers/text-layout.js`), and no browser text box reproduces that layout: a textarea or contenteditable wraps, spaces and places baselines its own way. So the editor draws nothing of the text: the Frame's real render, updated live, is the text, and the editor draws only the caret, selection and IME composition from the layout's own glyph positions, in the text node's Handle layer.

The editing logic is ProseMirror's model, state, transform, history and commands, vendored as ES modules (ADR 0004), without `prosemirror-view`. ProseMirror gives us a document of styled slices (marks), transactions, undo history and commands such as toggling bold, which is the hard part of rich text. Keystrokes, IME composition and clipboard events land in a hidden textarea and are turned into ProseMirror transactions, as CodeMirror and Figma take input.

Spec: `.scratch/text-editing/spec.md`.

## Considered Options

- **An invisible textarea over the render**: browser caret, selection and IME for free, but the browser lays out the hidden text itself, so the caret and highlight drift from the glyphs.
- **A styled contenteditable** (including full ProseMirror with `prosemirror-view`, as in canvas-pi): the least to build, but the render is hidden while editing and wrapping and line positions jump on entering and leaving.
- **Raw key events** instead of a hidden textarea: no IME, and paste and spellcheck need work-arounds.

## Consequences

- We own caret movement, hit-testing and selection drawing, so the layout must report every character's position (ADR 0031).
- ProseMirror is an editing-time dependency only: the Document stores Runs, not ProseMirror JSON, and renderers never load it.
