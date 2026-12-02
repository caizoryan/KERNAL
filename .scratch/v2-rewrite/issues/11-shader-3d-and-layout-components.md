# 11: Declarative shader effects, Three.js 3D stage, stack layouts, and remaining Core components

**What to build:** Build `sdk/shader.js` (declarative `defineShaderEffect` + GLSL chunks + texture budget caps), `sdk/three.js` (shared offscreen `WebGLRenderer`, `CanvasTexture` marks painter, spherical camera, and `OrbitStageDisplay`), and `sdk/stack-layout.js` (axis-parameterized layout + reorder/gap Handle), then port the remaining Core components: all bitmap/shader effects (`dither`, `duotone-dither`, `grain`, `lens-blur`, `glass`, `glow`, `depth`, `refraction`, `rough-edge`, `blend`, `chromatic`, `motion-blur`, `grain-brush`), 3D/fold components (`accordion`, `radial-accordion`, `ribbon`, `wraptype`, `fold`, `booklet`, `ghost`), layout (`rows`, `columns`, `kaleidoscope`, `repeat`, `quad-grid`, `grid`), media/animation (`image`, `video`, `mp4`, `keyframes`, `time`), and data/colour primitives (`colour`, `colour-hsl`, `gradient`, `extract-colours`, `vectorize`, `slider2D`, `string`, `clamp`, `add`, `mul`, `divide`, `case`, `join`, `split`, `replace`, `log`, `preview`, `dimension`, `speech-bubble`, `draw-line`, `dust`, `flow-field`, `morph`, `recolour`, `slice`, `snowflake`, `swirl`, `tiny-stroke`). Exclude `wg-*` from Core.

**Blocked by:** 07: Component SDK core and 10 anchor components

**Status:** ready-for-agent

- [ ] `rows` and `columns` share one `sdk/stack-layout.js` implementation; all 14 shader/bitmap effects use `sdk/shader.js` with bounded WebGL texture sizes
- [ ] `accordion`, `radial-accordion`, `ribbon`, and `wraptype` share `sdk/three.js` runtime and orbit stage display with stable texture caches across Clock ticks
- [ ] `core/keyframes` supports timeline keyframe editing and timed Value Handle routing (`editOutput`) with `core/mp4` / `core/time` stepping the Clock reproducibly
- [ ] All Core components ship in uniform `<name>/<name>.js` + `<name>.svg` folders (no `wg-*` campaign components in Core) and render cleanly
