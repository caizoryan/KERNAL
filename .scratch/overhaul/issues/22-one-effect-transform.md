# 22: Fold the hand-copied GL effects into `effectTransform`

Status: ready-for-agent

**Phase:** 3 (GL effect stack). **Effort:** M. **Plan:** [phase-3-plan.md](../phase-3-plan.md).

## What to build

`components/shader/effect.js` `effectTransform` is used by eight effects. Seven more copy its body by hand: `shader`, `grain`, `dither`, `duotone-dither`, `lens-blur`, `grain-brush` and `mask` (perf audit item 11). Extend `effectTransform` so that every one of them can use it:

- an optional `handle(inputs, data)` whose result is added to the outputs, including when the runtime is missing (off-browser) and when the transform throws;
- an optional placement (`x`/`y` from inputs, defaulting to the current (0, 0));
- a `fragment` that may be a function of `(inputs, data)`, for `shader`, whose fragment is user data;
- extra textures, as now.

Then port the seven effects. The runtime (`shader-gl.js`) stays one per node.

## Acceptance

- [ ] No Component outside `effect.js` calls `gl.render` for the shader runtime, or keeps its own `last` outputs.
- [ ] Error behaviour is unchanged: a fragment that fails keeps the last image and still shows the error; `handle` is still output.
- [ ] Off-browser (Node), each effect returns its old shape (`{ marks: [] }` or `{ marks: [], handle }`).
- [ ] Node tests for `effectTransform` cover handle, placement, function fragment and error-with-last-outputs, using a fake runtime.
- [ ] Real-Chrome before/after pixel captures match for each of the seven effects on a disposable copy of a Document that uses it.
- [ ] `npm test`, `npm run test:board`, `git diff --check`.

## Comments
