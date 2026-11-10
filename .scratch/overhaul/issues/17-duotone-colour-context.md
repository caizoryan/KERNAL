# 17: Reuse the duotone named-colour parser context

Status: ready-for-human

**Blocked by:** none. **Effort:** S.

## Build

`components/duotone-dither/duotone-dither.js:rgbOf` allocates a canvas/context each time a non-directly-parsed string is resolved. Lazily reuse one browser-only 2D parser context per module/document lifetime. Direct hex/rgb/hsl parsing and headless behaviour remain unchanged. Do not add an unbounded string cache. Reuse must not carry a previous fillStyle through an invalid colour and alter fallback behaviour.

## Acceptance

- [x] Repeated named colours allocate at most one parser canvas/context; directly parsed colours allocate none.
- [x] Test alternating valid/invalid names, gray/grey, whitespace/case, shadow/highlight fallbacks and headless invocation.
- [x] Existing transparent/alpha and supported CSS-colour semantics do not silently change; document a discovered existing colour bug separately rather than mixing it into reuse.
- [x] Failed/unavailable context has safe documented behaviour; module import does not require document.
- [ ] Browser output comparison and repeated-evaluation allocation evidence recorded; full suite passes.

## Comments

Planning only. Keep the change local; shared effect-stack consolidation remains Phase 3.

2026-11-09: Implemented. `rgbOf` (now exported for tests) uses one lazily created 2D context per document via `parserContext()`; directly parsed colours and headless calls allocate nothing; a failed/null context is remembered per document (no retry canvases) and gives the fallback. `fillStyle` is reset to the `#808080` sentinel on every call, so an invalid name never inherits the previous colour. No string cache. Tests in `test/duotone-dither.test.js` (fake document counting canvases: 20 repeated names -> 1 canvas, 0 for hex/rgb; valid/invalid alternation, case/whitespace, gray, headless, null context). `npm test` 612 pass.
Existing quirk, not changed: "grey" resolves to `#808080`, which the sentinel check treats as invalid, so it takes the shadow/highlight fallback (only "gray" works). Document separately/fix in its own change.
Remaining (human): browser output comparison and real-browser allocation evidence (not done; no browser run).
