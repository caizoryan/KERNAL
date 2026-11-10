# 23: Recover from a lost WebGL context

Status: ready-for-agent

**Phase:** 3. **Blocked by:** 22, for the effect side. **Effort:** S–M.

## What to build

Nothing listens for `webglcontextlost` (perf audit item 10). Documents with about 15 GL nodes sit near the browser's limit of roughly 16 contexts, so a dropped context leaves a blank canvas until reload.

- **Shader runtime (`shader-gl.js`):** on `webglcontextlost`, call `preventDefault()`. On `webglcontextrestored`, rebuild the program, textures and quad, then call the node's `invalidate` so it re-renders. While the context is lost, `render` does nothing and doesn't throw. The node keeps showing its last bitmap.
- **Paper renderers** (three.js in accordion/ribbon runtime and Display): use the same events. three.js restores its own GL state; textures need `needsUpdate`, and the scene needs a redraw.

A shared GL context (perf 10, L) is out of scope.

## Acceptance

- [ ] Browser test: force a loss with `WEBGL_lose_context.loseContext()` and then `restoreContext()` on one effect node and one paper Display. The picture comes back without a reload, and no page errors occur.
- [ ] A render during the lost period doesn't throw or replace the last good outputs.
- [ ] `dispose()` still works on a lost context.
- [ ] `npm test`, `npm run test:board`, `git diff --check`.

## Comments
