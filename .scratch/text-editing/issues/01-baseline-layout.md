# 01: Baseline layout that keeps every character

**What to build:** Make `app/renderers/text-layout.js` the one text layout every renderer reads, placed on baselines and keeping every character. Today canvas draws each line at the em-box top (`textBaseline = "top"`) and SVG at the font's ascent (`dominant-baseline: text-before-edge`), so SVG text sits about 0.13em lower; and runs of spaces collapse to one, so some characters have no position. After this ticket the layout returns, per line, its baseline y and glyph runs with x positions and source offsets (start/end index into the text), and both renderers draw at those baselines. Single style only; Runs come in 02. Spec: `.scratch/text-editing/spec.md` (Layout, decisions 1–6 and 24). ADR 0031.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] The layout returns lines with a baseline y, and each line's source start/end offsets; a measure function also reports the em-box ascent (`alphabeticBaseline` measured from `textBaseline = "top"`, falling back to `fontBoundingBoxAscent`)
- [x] First baseline = `y` + em-box ascent; later lines `leading` apart (as now)
- [x] Runs of spaces are drawn as typed; a space at a wrap isn't drawn but keeps its offset at the line's end; every source offset maps to a caret position (a helper `caretAt(layout, offset) -> { x, baseline, line }` and `offsetAt(layout, point)` exist and are tested)
- [x] Canvas draws with `textBaseline = "alphabetic"` at the baseline; SVG writes `y` at the baseline and no longer emits `dominant-baseline`
- [x] Outside a browser, ascent is estimated at 0.8em
- [x] A single-size text node renders on canvas exactly where it did before (pixel check of a PNG export, or glyph bounds in the browser)
- [x] In the browser, the same text node in a canvas Frame and an SVG Frame has the same glyph top within 0.5pt (the KERNAL case from the screen recording: Times, large size)
- [x] Layout tests: spaces, wrap at spaces, newlines, overlong words, lines dropped below the box; existing `svg-renderer`/`svg-marks` tests updated

## Comments

- Interface (agent, awaiting browser checks): `layoutText(mark, measure) -> { lines, measure }`. A line is `{ baseline, x, width, text, start, end, segments }`; `text` is what is drawn, `start`/`end` index `mark.text` (`end` also covers spaces hidden at a wrap; a `\n` offset belongs to no line), and `segments` is `[{ text, x, start, end, font }]` (one per line for now; Runs add more). Empty lines keep one empty segment so a caret has a place; renderers skip empty text.
- Measure contract: `measure(text, font) -> width`, optionally carrying `measure.ascent(font) -> em-box top to baseline`. Without it layout uses 0.8em. `measureWith(ctx)` (canvas.js) sets `.ascent` via `textBaseline = "top"` and `Math.abs(alphabeticBaseline)`, falling back to `fontBoundingBoxAscent`; svg.js's `estimate` has `.ascent` at 0.8em. frame-display.js and frame-export.js needed no change.
- Helpers in text-layout.js: `caretAt(layout, offset) -> { x, baseline, line }` (line is an index; an offset at a wrap belongs to the next line, one inside hidden spaces sits at the end of the drawn text) and `offsetAt(layout, { x, y }) -> offset` (nearest line by baseline midpoints, nearest character boundary; never lands inside hidden spaces).
- Unchecked, for the browser: (1) `alphabeticBaseline` sign/size with `textBaseline="top"` (code takes its absolute value; expect about 76.3 for Times 100px); (2) canvas PNG export unchanged versus before; (3) KERNAL text in a canvas Frame and an SVG Frame, glyph tops within 0.5pt.
- Browser check (coordinator, 2026-11-26): Times 150px "KERNAL": old canvas (`top`), new canvas and the SVG renderer all put the glyph top on pixel row 52. `measure.ascent` = 114.39 = 0.763em, matching the em-box ascent; the `Math.abs(alphabeticBaseline)` sign handling is right.
- Follow-ups noted: trailing spaces at a paragraph end now count toward `width`, shifting centre/right alignment (handled in 02); the editor's overflow display (06) needs a layout option that keeps lines below the box.
