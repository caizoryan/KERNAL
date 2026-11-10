# 24: One paper scene behind accordion and ribbon

Status: ready-for-agent

**Phase:** 3 (paper scene, architecture candidate 4). **Effort:** M.

## What to build

`components/accordion/accordion-scene.js` and `components/ribbon/ribbon-scene.js` copy the same pieces:

- `FOV`, `isNone`, `css` and camera fitting;
- the two-sided material sets (front, back, print; lit and flat);
- lights;
- texture painting with an `onImage` redraw;
- the offscreen runtime.

`*-display.js` each copy the orbit, zoom and gesture lifecycle as well. Move all of these into one shared module, for example `components/paper/paper-scene.js` plus a Display helper. Accordion and ribbon keep only their geometry: panels or strip.

Fix the texture cache that never hits (perf 5) in the shared `paint`. Key on the marks element by element, not on the identity of the array. Both transforms build a new array every evaluation (`accordion.js` `layoutSheet`; `ribbon.js` `[inputs.marks].flat(Infinity)`). **Image marks compare by `version`**, because an upstream GL bitmap changes in place (ADR 0009), so its texture must still repaint.

## Acceptance

- [ ] Accordion and ribbon scene/Display files hold only their own geometry and fields; the shared parts are in one module.
- [ ] Counter test (fake renderer): repeated evaluations with equal marks paint 0 times after the first. A changed mark, size or paper paints once. A new image `version` paints once. A late image arrival repaints once.
- [ ] Clock playback on `woodgreen-3d-contd` (ticket 33 workload): paints per frame drop to 0 when the sheet's marks don't change. Record a same-session before/after.
- [ ] Real-Chrome before/after captures match for accordion and ribbon (output and Display), and orbit/zoom/edge-drag still edit the same fields.
- [ ] `npm test`, `npm run test:board`, `git diff --check`.

## Comments
