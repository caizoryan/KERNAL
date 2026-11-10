# Phase 3: shared modules under Components

Status: needs-triage

## Goal

Several Components each carry their own copy of the same machinery, so a performance fix has to be made once per copy, and usually only one copy gets it. Phase 3 moves each piece of copied machinery into one module and then makes the fix there. Each part stands on its own and can ship in any order. Order them by how many Documents use them. This is a plan only; no implementation or new measurements are claimed.

## What is there today (2026-11-09 source reading)

- **GL effect stack.** `components/shader/effect.js` already has `effectTransform` (glow, refraction, depth, glass, chromatic, blend, motion-blur and rough-edge use it). Seven Components still copy its body by hand: `shader`, `grain`, `dither`, `duotone-dither`, `lens-blur`, `grain-brush` and `mask`. They differ only in that they also output a `handle`, place the output at `x`/`y` rather than (0, 0), or take extra textures. Every effect has one WebGL context per node (`shader-gl.js:16`), and nothing anywhere listens for `webglcontextlost`.
- **Paper scene.** `accordion-scene.js` and `ribbon-scene.js` each define the same `FOV`, `isNone`, `css`, two-sided material sets, texture `paint` with a cache, and offscreen runtime. `*-display.js` each re-implement orbit, zoom and dragging the edge. The texture cache compares `marks` by identity, but both transforms build a new array every evaluation (`accordion.js` `layoutSheet`, `ribbon.js` `[inputs.marks].flat(Infinity)`), so it never hits. The texture is repainted and re-uploaded on every evaluation, including every Clock frame downstream of `keyframes`.
- **Box Handle and mark geometry.** The group-move work already gave seven Components (`image`, `columns`, `union`, `group`, `path`, `tiny-stroke`, `circle`) a shared `mountBox`/`boxHandle`, so most of architecture candidate 3 is done. What remains: `core/handles.js` (320 lines) still mixes DOM-free maths (`movedFields`, `resized*`, `markBounds`, `scaledGroup`, `rotatedGroup`, `groupMoveFields`, `nudge*`) with DOM mounting (`drag`, `mountBox`, layer creation). `union`'s Handle runs `outline()` a second time in `bounds()` (`union.js:61`, `74`), and it re-unions when only `x`/`y` change. `intersections` flattens rings and clips every pair on every evaluation, with no cache. It is about 99% of the first evaluation on the intersect Documents.

## Tickets

| Order | Ticket | Part | Effort | State |
|---|---|---|---|---|
| 1 | [22](issues/22-one-effect-transform.md) | Fold the seven hand-copied GL effects into `effectTransform` | M | ready-for-agent |
| 2 | [23](issues/23-gl-context-loss.md) | Context-loss handling for the shader runtime and the paper renderers | S–M | ready-for-agent; after 22 |
| 3 | [24](issues/24-paper-scene-module.md) | One paper scene module behind accordion and ribbon, with a texture cache that hits | M | ready-for-agent |
| 4 | [25](issues/25-orbit-resolution.md) | Lower render resolution while orbiting a paper Display | S | needs-info: what quality is acceptable mid-orbit |
| 5 | [26](issues/26-split-handles-module.md) | Split `core/handles.js` into DOM-free geometry and DOM mounting | S–M | ready-for-agent |
| 6 | [27](issues/27-union-once.md) | `union` computes its outline once per evaluation; a move doesn't re-union | S | ready-for-agent; after 26 |
| 7 | [28](issues/28-cached-mark-rings.md) | Cache flattened rings per mark and clip results per pair, for `intersections` | M | ready-for-agent |

The three parts are independent: 22→23, 24→25 and 26→27→28. Each chain can run as its own session. Ticket 19 (pixel budget, Phase 5, needs-info) slots into the stack 22 builds: when its policy is decided, it goes into `shader-gl.js`'s `render`, not into each effect.

## Cross-cutting rules

- **Bitmap marks are never "the same" across evaluations.** `bitmapMark` makes a new `version` on every call (ADR 0009), and the canvas behind it is changed in place. So any cache key that includes marks must compare image marks by `version`, never by `source`. Otherwise a texture painted from an upstream GL effect would go stale. Every cache ticket tests this case.
- **Output pixels are the contract.** Folding code together must not change what a Document renders. Use real Chrome/GPU before/after captures on Documents that use each Component (`wilson-prism-glass-blend`, `woodgreen-3d`, `woodgreen-3d-contd`, `wg-intersect-*`). Use disposable copies only.
- **Caches live in `context.resource`** (or a module-level `WeakMap` keyed by mark objects), so a node's removal or a Component reload frees them. No global registry with a lifetime of its own.
- Do not touch `old/` or real `documents/`.

## Validation

For every ticket: targeted tests first, then `npm test`, `npm run test:board` for anything that touches Board or Display DOM, and `git diff --check`. Count caches with counters, not timings: paints per evaluation, `polygonClipping` calls, `outline()` calls and contexts created. Then run a same-session before/after profile. The title-drag profile won't show these costs, so add workloads to `scripts/profiling/`:

- an Inspector scrub on an effect's parameter (`wilson-prism-glass-blend`);
- Clock playback through `keyframes`→`accordion` (`woodgreen-3d-contd`);
- an orbit drag on a ribbon Display;
- a path scrub feeding `intersections` (`wg-intersect-layouts`).

These are Phase 3's measuring stick, and Phase 4 (ticket 34) needs the Clock workload too.

## Exit criteria

1. No Component copies the body of `effectTransform`; a fix to the GL runtime reaches every effect.
2. A lost WebGL context restores its picture without a reload, and a test proves it.
3. A paper texture is painted only when its marks, size or paper actually change, including when an upstream GL bitmap changes.
4. `core/` holds the Handle geometry with no DOM; `union` runs one union per evaluation and none per move.
5. `intersections` re-clips only the pairs whose input marks changed. The intersect Documents' first evaluation and path scrub are re-measured.
6. Pixel equivalence is recorded for every refactored Component, kept separate from any timing claims.
