# 03: Inspector for one selected node

**What to build:** A hideable Inspector panel beside the Board shows Controls for the selected node. Schema Controls leave nodes entirely: a node shows its title, ports and Display (if any). The Inspector's open state lives in View state under `panels`, beside `palette`, with a keyboard shortcut to toggle it. Fields fed by an edge are read-only and show the value received, with a mark that they're wired. Hidden fields stay out. With nothing selected, the Inspector shows a short hint. Spec: `.scratch/handles-inspector-displays/spec.md`.

**Blocked by:** 01, 02

**Status:** resolved

- [x] Nodes no longer render schema Controls; components with a Display still show it on the node
- [x] Selecting one node shows all its non-hidden fields in the Inspector, editable with the Control for each kind
- [x] An Inspector edit is live while gesturing and one Transaction (one undo step) when done
- [x] A wired field is read-only, shows its received value and is marked as wired
- [x] The Inspector shows and hides via a button and a keyboard shortcut (ignored while typing), and its state persists in the viewer's View state
- [x] Agents see the Inspector's open state in View state
- [x] Browser check: select a circle, edit its fill in the Inspector, see the Frame update; wire its `x` and see `x` read-only

## Answer

Implemented on branch `handles-inspector-displays`.
