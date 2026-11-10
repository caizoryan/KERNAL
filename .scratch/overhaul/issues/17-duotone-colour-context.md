# 17: Reuse the duotone named-colour parser context

Status: ready-for-agent

**Blocked by:** none. **Effort:** S.

## Build

`components/duotone-dither/duotone-dither.js:rgbOf` allocates a canvas/context each time a non-directly-parsed string is resolved. Lazily reuse one browser-only 2D parser context per module/document lifetime. Direct hex/rgb/hsl parsing and headless behaviour remain unchanged. Do not add an unbounded string cache. Reuse must not carry a previous fillStyle through an invalid colour and alter fallback behaviour.

## Acceptance

- [ ] Repeated named colours allocate at most one parser canvas/context; directly parsed colours allocate none.
- [ ] Test alternating valid/invalid names, gray/grey, whitespace/case, shadow/highlight fallbacks and headless invocation.
- [ ] Existing transparent/alpha and supported CSS-colour semantics do not silently change; document a discovered existing colour bug separately rather than mixing it into reuse.
- [ ] Failed/unavailable context has safe documented behaviour; module import does not require document.
- [ ] Browser output comparison and repeated-evaluation allocation evidence recorded; full suite passes.

## Comments

Planning only. Keep the change local; shared effect-stack consolidation remains Phase 3.
