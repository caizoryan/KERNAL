# Vendored ProseMirror (model side only)

ES modules copied from the npm `dist/index.js` (or `index.js`) of each package; the only change is that bare
imports are rewritten to sibling relative paths (`from './prosemirror-model.js'`), so there is exactly one copy of
each module and it loads in the browser and in Node with no import map. No `prosemirror-view` (ADR 0030).
Each package's MIT licence is in `LICENSE-<package>`.

| File | Package | Version |
| --- | --- | --- |
| prosemirror-model.js | prosemirror-model | 1.25.13 |
| prosemirror-state.js | prosemirror-state | 1.4.4 |
| prosemirror-transform.js | prosemirror-transform | 1.12.7 |
| prosemirror-history.js | prosemirror-history | 1.5.2 |
| prosemirror-commands.js | prosemirror-commands | 1.7.2 |
| prosemirror-keymap.js | prosemirror-keymap | 1.2.3 |
| orderedmap.js | orderedmap | 2.1.1 |
| rope-sequence.js | rope-sequence | 1.3.4 |
| w3c-keyname.js | w3c-keyname | 2.2.8 |

Import with `/vendor/prosemirror/prosemirror-model.js` (browser) or a relative path (Node).
