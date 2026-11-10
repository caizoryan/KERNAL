# 21: Choose and measure a lower-cost lens-blur quality policy

Status: needs-info

**Blocked by:** quality/preview/export decision; coordinate with 19 when changing raster scale. **Effort:** M.

## Evidence and decision

`components/lens-blur/lens-blur.js` emits a fixed 128-tap fragment shader. Reducing taps is not behaviour-preserving: bokeh shape, noise and highlight edges may change. Do not silently lower existing document/export quality and call it an easy win.

First compare 32/64/128 samples at identical pixel sizes and scene parameters. Fixtures: small/large radii, circular and polygon irises, curvature/rotation, bright isolated points, transparent edges and focus gradients. Measure actual GL workload/scrub latency as well as images. Decide between an explicit quality setting (default retaining 128 for existing Documents), a justified default change, or deferral. Preview-only lowering is acceptable only if the system has a reliable gesture/final-render distinction and restores final quality on release, cancellation, undo and export; do not create that infrastructure inside this ticket just to lower taps.

## Acceptance after decision

- [ ] Measurements and side-by-side images support the selected sample policy; rejected alternatives recorded.
- [ ] Default/legacy document behaviour and export quality are explicit; schema/default tests cover any new setting.
- [ ] Fragment program cache does not recompile unnecessarily on each evaluation; sample bounds are finite and supported by WebGL shader-loop constraints.
- [ ] Effective pixel scale agrees with ticket 19 if budget downsampling lands; radius/origin/focus retain logical geometry.
- [ ] Browser visual/GL checks cover all fixtures and transparent marks; handles and undo unchanged.
- [ ] Targeted/full tests pass, quality trade-off and measured speedup documented. If no safe win is demonstrated, defer honestly.

## Comments

Planning only. Shared GL effect-stack architecture remains Phase 3. A lower tap count is a proposal, not an accepted quality regression.
