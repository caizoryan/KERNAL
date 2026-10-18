# Bitmaps live in browser memory, referenced by marks

A node that produces pixels (the `shader` component) keeps them in a canvas it owns in browser memory, and its image mark carries that canvas as `source`. Like all evaluated values (ADR 0001) the pixels are never persisted or sent as truth.

- **Node-owned resources.** A Transform stays pure, so what must outlive one evaluation (a canvas, a GL context) is asked for through `context.resource(name, create, dispose)`. The evaluator owns the store and disposes a node's resources when the node is removed, changes component, or components reload or the evaluator is discarded.
- **Drawn directly, rasterised on export.** The canvas renderer `drawImage`s the source with no copy or encoding. Only outputs that need bytes (the SVG renderer; SVG export) encode it to a data URL.
- **Serialised as descriptors.** A canvas stringifies to `{}`, so a bitmap mark carries a non-enumerable `toJSON` giving `{ type: "image", x, y, width, height, source: "bitmap", sourceWidth, sourceHeight }`. Agents reading outputs see what the mark is; ordinary marks and their tests are unaffected.
- **Change detection.** Every evaluation returns a fresh mark with a bumped `version`, so a node reusing one canvas still makes its Frames redraw.

## Rejected

- **Data URLs in marks**: encodes and decodes every frame of an animation, and bloats outputs sent to agents.
- **Blob URLs**: still an encode per frame, plus a lifetime to revoke that nothing owns.
- **A global registry of bitmaps by id**: a second store with its own lifetime and invalidation, against "one source of truth per kind of state"; marks would reference ids that can dangle.
