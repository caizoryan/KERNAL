# 02: Components export their Displays

**What to build:** A component exports its Display, the UI shown on its node's body, instead of the app looking it up by name or by field kind. Move Frame's picture and export buttons, the slider (slider), the point pad (slider2D), the fold-line editor (fold) and ghost's paper editor (ghost) onto their components. Schema Controls still render on nodes in this ticket, so nothing changes visibly: this is a prefactor so the Inspector ticket can take Controls off nodes without losing these interactions. A Display receives node data, the evaluation result, `edit`/`editFields` (live and final, as Controls use today) and View state access where needed (fold lines). Spec: `.scratch/handles-inspector-displays/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] Frame, slider, slider2D, fold and ghost each export a Display; the app no longer has a name lookup for displays or special-cases ghost-layout and fold-lines in the generic Controls
- [x] These special field kinds don't also render a duplicate Control on the node
- [x] Frame draws and exports exactly as before
- [x] Dragging the slider, the point pad, fold lines and ghost paragraphs (with residue words) behaves exactly as before: live while dragging, one undo step on release
- [x] The browser check (`npm run test:browser`) still passes and drives at least one Display edit

## Answer

Implemented on branch `handles-inspector-displays`.
