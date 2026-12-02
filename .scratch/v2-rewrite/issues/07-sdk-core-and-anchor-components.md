# 07: Component SDK core and 10 anchor components

**What to build:** Build the core `sdk/` modules (`sdk/schema.js` with auto-derived `inputs` and presets, `sdk/handles.js`, `sdk/lens.js`, `sdk/geometry.js`, `sdk/media.js`, `sdk/shader.js`) and port 10 representative anchor components in uniform `<name>/<name>.js` + `<name>.svg` folders (`core/rect`, `core/circle`, `core/text`, `core/path`, `core/group`, `core/frame`, `core/number`, `core/slider`, `core/map`, `core/shader`) to prove every SDK seam, Display lifecycle, Value Handle, and resource cleanup contract before porting the remaining component families.

**Blocked by:** 05: Board, Inspector, unified Renderers, and @ui-sdk/web shell, 06: Unified Visual Handles and Value Handles (editOutput)

**Status:** ready-for-agent

- [ ] `sdk/schema.js` derives `inputs` automatically from `schema` (respecting `input: false` and extra inputs like `marks`) and provides composable presets (`strokeStyle`, `boxTransform`, `effectCanvas`, `focusOrigin`, `typography`)
- [ ] `sdk/geometry.js` and `sdk/handles.js` centralize 2D affine matrices, bounds, curves, circle/bounds/rotate/scale handles, and shared `useDrag` integration so shape components stay concise
- [ ] `sdk/lens.js` powers `core/number`, `core/slider`, and `core/map` Value Handles with bidirectional upstream editing verified in an interactive Frame
- [ ] `core/frame` renders live Canvas/SVG previews, exports PNG/JPEG/SVG, steps the single shared Clock, and disposes `core/shader` WebGL resources cleanly on node removal or reload
- [ ] All 10 anchor components work together in a live graph (shapes → group/shader → frame) with zero cross-component relative imports
