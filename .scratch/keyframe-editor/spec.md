# Spec: Keyframe editor

Status: ready-for-agent

Read first: `GLOSSARY.md` (Clock, Display, Node data, Transform, Evaluation), `docs/adr/0005-single-animation-frame-loop.md`, `docs/components.md`. This spec uses the glossary's vocabulary throughout.

## Problem Statement

Animating a value today means building arithmetic from a `time` node (time → mul → add → swirl's `cameraPitch`, as in wilson-hi-def). That gives only straight lines and loops of maths: a value can't hold still, ease in, or go 0 → 80 → 20 at chosen moments. There is no way to say "at 1 s this is 40, at 3 s it is 120".

## Solution

A `keyframes` component. Its node data holds **tracks**: a track is a name and a list of **keyframes**, each a time in seconds, a value and an easing into the next one. On each evaluation it reads the Clock's time and outputs one number per track, named after the track (the way `number` names its output by `key`), so a track called `pitch` wires straight into swirl's `cameraPitch`.

Its Display is a timeline on the node body: a time ruler, one row per track with its keyframes as diamonds, the value curve of the selected track (fitted to its keys), and a playhead that follows the Clock. Keyframes are added, dragged in time and value, given an easing and deleted there; each gesture is one Transaction. The Transform stays pure: the same time and the same node data always give the same outputs (ADR 0005), so MP4 export and scrubbing see exactly what playback sees.

## Design

### Node data

```js
{
  duration: 4,              // seconds the timeline shows; after it, see `after`
  after: "hold",            // "hold" (last value stays) | "loop" | "pingpong"
  tracks: [
    { name: "pitch", keys: [
      { t: 0, value: 20, ease: "ease-in-out" },  // ease: how it travels to the next key
      { t: 2, value: 80, ease: "linear" },
      { t: 4, value: 20 },
    ] },
  ],
}
```

Schema: `duration` (number, min 0.01), `after` (choice), `tracks` (a new kind, `keyframes`, which the Inspector shows as JSON like `fold-lines`, while the Display edits it richly).

### Evaluation

- `export const time = true`, so `context.time` arrives and the node re-evaluates as the Clock moves. An optional `time` input, when wired, replaces it (a slowed, offset or looped time from other nodes).
- `export const outputs = {}` plus one output per track name, discovered after evaluation like `number`'s keyed output (`outputPorts` already shows these).
- The maths lives in `components/keyframes/curve.js`, DOM-free and tested: `valueAt(keys, t, { duration, after })`. Before the first key it holds the first value; between two keys it eases from one to the next by the earlier key's `ease`; after the last key it follows `after`. Easings: `linear`, `hold` (steps), `ease-in`, `ease-out` and `ease-in-out` (cubic). Keys are kept sorted by `t`; two keys at the same time take the later one.
- A track with no keys outputs nothing on that port.

### Display (`keyframes-display.js`)

- **Ruler** across the top, 0 … `duration`. Clicking or dragging on it seeks the Clock (`clock.seek`), the same as scrubbing the transport.
- **Playhead**: a line at `clock.time()`, wrapped by `after` so it stays on the ruler while looping.
- **Track rows**: one per track, with its name and current value, and its keys as diamonds. Clicking a row selects that track; the selected track also shows its value curve, drawn by sampling `valueAt`, so easing is visible.
- **Editing**, all through `editFields` (live while dragging, one Transaction on release):
  - drag a diamond sideways to change its time (it snaps to whole frames when the Clock steps in frames) and, on the curve, up and down to change its value;
  - double-click a row to add a key there, valued at what the track outputs at that time;
  - a **Key** button adds a key on the selected track at the playhead;
  - select a key and choose its easing from a small menu, or delete it with ⌫ (handled on the Display, not passed to the Board's delete);
  - add, rename and remove tracks from the row names.
- Clicks and drags inside the Display stop there, so they don't start a Board pan or selection.

### Glossary additions

- **Keyframe**: a value a track reaches at a time, and the easing it travels by to the next one. _Avoid_: key (in prose), waypoint.
- **Track**: a named list of keyframes in a keyframes node; its value at the Clock's time is the node's output of that name. _Avoid_: channel (a variable is a wireless connection), curve, lane.

## Out of scope (first version)

- Values other than numbers (points, colours). A point is two tracks; colour tracks can follow once number tracks work.
- Bezier tangent handles per key; the named easings cover the first version.
- Recording keys by dragging a Handle on a Frame while the Clock plays.
- One timeline driving several nodes' fields directly; tracks are wired like any other output.

## Open questions

1. ~~**Time source**~~: decided. The node reads the Clock itself (`time = true`); an optional `time` input replaces it when wired.
2. ~~**After the last key**~~: decided. `after` defaults to `hold`: the last value stays once the timeline ends. `loop` and `pingpong` stay available.
3. ~~**Track rows vs. one value graph**~~: decided. Stacked track rows with diamonds (a dope sheet), plus the value curve of the selected track only.
4. ~~**Value range on the curve**~~: decided. The curve fits the selected track's lowest and highest key values with 10% padding (a flat track spans its value ± 1). The range holds still during a drag, so a key never runs away under the pointer, and refits on release. A fixed range per track can come later if fitting isn't enough.

## Issues

1. `issues/01-curve-and-transform.md`: `curve.js` with easings and `after`, the `keyframes` component with one output per track, and the `time` input override. Fully tested in Node, no Display.
2. `issues/02-timeline-display.md`: the ruler, the playhead following the Clock, seeking from the ruler, and track rows showing keys and current values. Read-only.
3. `issues/03-editing-keys.md`: adding, dragging (time and value), easing and deleting keys, with frame snapping, as one Transaction per gesture.
4. `issues/04-tracks.md`: adding, renaming and removing tracks, and the glossary and `docs/components.md` entries.
