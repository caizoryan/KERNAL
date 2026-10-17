# Renderers use native Canvas 2D and hand-written SVG; no p5, q5 or PDF for now

The first implementation has two renderers: Canvas (the browser's Canvas 2D API, which also gives PNG/JPEG via `toBlob`) and SVG (a small hand-written module). Marks map almost directly onto both, so p5 and q5 (about 280k vendored lines in the old app) are dropped. PDF is deliberately out of scope for this implementation; when it returns, PDFKit vendored as a static file is the expected route. MP4 waits until it is a goal (WebCodecs plus a small vendored muxer).
