# 19: Bound shader raster dimensions and pixel cost

Status: needs-info

**Blocked by:** explicit budget and oversize policy. **Effort:** M.

## Evidence and decision

`components/shader/shader-gl.js:render` directly rounds width×resolution and height×resolution into canvas dimensions. No finite validation, hardware-size constraint or total-pixel budget is applied. Schema minimums do not protect wired inputs.

Choose maximum pixels and dimensions, plus downsampling versus visible failure. Proposed direction: aspect-preserving uniform downsampling within the pixel budget and relevant device limits, without changing logical mark bounds. Do not invent numeric thresholds from this plan. Inventory existing document sizes/resolutions first and record effects on current artwork and raster export.

## Implementation after decision

Extract a pure tested dimension/budget calculation and enforce it before allocation/upload. Cover main canvas and all sampler rasters. Query applicable texture/renderbuffer/viewport limits once per runtime as appropriate; hardware limits alone are not an application pixel budget.

**Important:** effects including lens-blur and duotone-dither compute pixel-space uniforms using requested `data.resolution`. If rendering is downsampled, those uniforms must use the effective scale or output changes shape/blur radius. Establish one compatible runtime/caller contract; audit all runtime users. uResolution, source uploads and physical output pixels must agree. Handle finite logical dimensions and non-finite/invalid inputs deterministically. Keep Phase 3 effect-stack consolidation out of scope.

## Acceptance

- [ ] Budget/policy approved and current-document inventory recorded.
- [ ] Pure tests cover wide/tall/square inputs, rounding, small dimensions, hardware limits, huge/negative/zero/NaN/Infinity values and total-pixel bound.
- [ ] Browser GL tests prove main/sampler dimensions and effective pixel-space uniform scaling agree, including non-square outputs.
- [ ] Ordinary in-budget default images remain equivalent; oversize policy is visible/documented and export implications explicit.
- [ ] GPU before/after pixels, memory proxy and latency evidence recorded; visual quality check performed; full tests pass.

## Comments

Planning only. Shared contexts/context-loss handling remain Phase 3, not prerequisites for this guard.
