# 16: Reuse each Frame Display's canvas

Status: ready-for-agent

**Blocked by:** none; deliver after the Outline slice. **Effort:** S–M.

## Build

`components/frame/frame-display.js` currently creates a canvas on each canvas renderer invocation and replaces the surface children. Retain a canvas per mounted FrameDisplay, not globally and not shared with raster exports. Reuse it for marks/size/font/image redraws; keep logical size and DPR correct. Changing renderer must remove the previous surface without allowing stale callbacks to restore it.

Ensure redraw callbacks read current marks, size and renderer. A late image/font completion or queued Clock callback must not repaint old content or write after Display disposal. Inspect the Clock cancellation/lifetime API before choosing cleanup. Preserve canvas/SVG renderer behaviour, overlay hit testing, Handles and export; do not redesign rendering APIs unnecessarily.

## Acceptance

- [ ] Allocation/DOM-identity test: repeated canvas draws retain one canvas per Display lifetime; separate Displays own separate canvases.
- [ ] Marks edits, resize and DPR handling clear/redraw correctly with no accumulating pixels.
- [ ] canvas→SVG→canvas, delayed image/font loads and unmount have explicit browser coverage; stale callbacks cannot resurrect old rendering.
- [ ] Frame selection/Handles and export remain correct; exports do not reuse the preview canvas as mutable scratch state.
- [ ] Same-session animation/scrub allocation and timing evidence recorded; full tests pass; visual comparison checked separately.

## Comments

Planning only. Source: FrameDisplay's `renderers.canvas`, `draw` and font-loading effect. No allocation or performance measurement performed for this plan.
