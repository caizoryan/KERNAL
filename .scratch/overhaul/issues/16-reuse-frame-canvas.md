# 16: Reuse each Frame Display's canvas

Status: ready-for-human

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

### 2026-11-09 implementation

Built `components/frame/canvas-surface.js` (DOM-free; injected canvas factory, painter, Clock scheduling, DPR). `FrameDisplay` makes one per Display. It creates its canvas once, redraws in place (`renderMarks` resets size and clears each draw), and reads size/DPR at each draw. Every draw bumps an epoch: an image-arrival redraw, or a callback already queued on the Clock, from a superseded draw is a no-op. The Clock has no cancel API (`next` only adds to a Set), so staleness is guarded by epoch and a disposed flag, not by cancellation. Switching to SVG calls `release()` (voids pending callbacks; canvas object kept, detached). `onCleanup` disposes; the font-load `clock.next(draw)` also stops at disposal and draws current state. Exports still create their own canvas in `exportRaster`; Handles/overlay untouched.

Tests: `test/frame-canvas-surface.test.js` (8 cases): one canvas per Display across draws, separate Displays separate canvases, size/DPR re-read, late image redraw, superseded-marks image callback, queued Clock callback voided, canvas->svg->canvas retains the canvas, nothing paints after dispose. These cover the fake-canvas allocation counts only; `FrameDisplay` wiring itself has no Node coverage.

Not done / human check: browser coverage (real canvas->SVG->canvas toggle, delayed image/font load, unmount), DPR change and resize with no accumulated pixels, Handles selection and PNG/JPEG/SVG export in a running Board, same-session animation/scrub allocation and timing evidence, visual comparison. Acceptance boxes left unticked for these.
