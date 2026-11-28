import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutText, caretAt, offsetAt } from "../app/renderers/text-layout.js";
import { renderSVG } from "../app/renderers/svg.js";

// Every character is 10 wide and the ascent is 8, so positions are easy to read.
const measure = (text) => text.length * 10;
measure.ascent = () => 8;
const box = { x: 5, y: 20, fontSize: 10, leading: 12, width: 100, height: 100 };
const lay = (text, extra) => layoutText({ ...box, text, ...extra }, measure);
const texts = (layout) => layout.lines.map((line) => line.text);

test("the first baseline is the em-box ascent below y, later lines a leading apart", () => {
	const { lines } = lay("a\nb\nc");
	assert.deepEqual(lines.map((line) => line.baseline), [28, 40, 52]);
	assert.equal(lines[0].x, 5);
});

test("ascent is estimated at 0.8em when the measure has none", () => {
	const plain = (text) => text.length * 5;
	const { lines } = layoutText({ ...box, fontSize: 50, text: "a" }, plain);
	assert.equal(lines[0].baseline, 20 + 40);
});

test("runs of spaces are kept as typed", () => {
	const { lines } = lay("a   b");
	assert.equal(lines[0].text, "a   b");
	assert.deepEqual([lines[0].start, lines[0].end], [0, 5]);
	assert.equal(caretAt(lay("a   b"), 4).x, 5 + 40);
});

test("lines wrap at spaces; the space at a wrap is not drawn but ends the earlier line", () => {
	const layout = lay("aaaa bbbb cccc");
	assert.deepEqual(texts(layout), ["aaaa bbbb", "cccc"]);
	const [first, second] = layout.lines;
	assert.deepEqual([first.start, first.end], [0, 10]);
	assert.deepEqual([second.start, second.end], [10, 14]);
	// Several spaces at a wrap all belong to the line before.
	const wide = lay("aaaa bbbb    cccc");
	assert.deepEqual(texts(wide), ["aaaa bbbb", "cccc"]);
	assert.deepEqual([wide.lines[0].end, wide.lines[1].start], [13, 13]);
});

test("newlines break lines and their offsets are skipped", () => {
	const layout = lay("ab\n\ncd");
	assert.deepEqual(texts(layout), ["ab", "", "cd"]);
	assert.deepEqual(layout.lines.map((line) => [line.start, line.end]), [[0, 2], [3, 3], [4, 6]]);
	assert.equal(caretAt(layout, 3).line, 1);
	assert.equal(caretAt(layout, 2).line, 0);
	assert.equal(caretAt(layout, 4).line, 2);
});

test("a word wider than the box stays whole on its own line", () => {
	const layout = lay("hi abcdefghijklmnop yo");
	assert.deepEqual(texts(layout), ["hi", "abcdefghijklmnop", "yo"]);
});

test("lines that start below the box are dropped, the first is always kept", () => {
	assert.deepEqual(texts(lay("a\nb\nc\nd", { height: 25 })), ["a", "b"]);
	assert.deepEqual(texts(lay("a\nb", { height: 1 })), ["a"]);
});

test("centre and right alignment place each line within the box", () => {
	// The box runs from x 50 to 150; "abcd" is 40 wide.
	assert.equal(lay("abcd", { align: "center", x: 50 }).lines[0].x, 80);
	assert.equal(lay("abcd", { align: "right", x: 50 }).lines[0].x, 110);
	assert.equal(lay("abcd", { align: "left", x: 50 }).lines[0].x, 50);
});

test("with no finite width, the part of the line `align` names sits on x", () => {
	assert.equal(lay("abcd", { align: "center", x: 50, width: Infinity }).lines[0].x, 30);
	assert.equal(lay("abcd", { align: "right", x: 50, width: undefined }).lines[0].x, 10);
});

test("lines hold segments with their own x and source range", () => {
	const [{ segments }] = lay("ab cd").lines;
	assert.deepEqual(segments.map(({ text, x, start, end }) => ({ text, x, start, end })), [{ text: "ab cd", x: 5, start: 0, end: 5 }]);
});

test("caretAt and offsetAt round trip for every drawn offset", () => {
	const layout = lay("aaaa bbbb  cccc\ndd");
	// Offset 10 is between two spaces hidden at the wrap, so it has no spot of its own.
	for (let offset = 0; offset <= 18; offset++) {
		if (offset === 10) continue;
		const { x, baseline } = caretAt(layout, offset);
		assert.equal(offsetAt(layout, { x, y: baseline }), offset, `offset ${offset}`);
	}
});

test("a caret at a wrap sits at the start of the next line; inside hidden spaces, at the end of the drawn text", () => {
	const layout = lay("aaaa bbbb    cccc");
	assert.deepEqual(caretAt(layout, 13), { x: 5, baseline: 40, line: 1 });
	assert.deepEqual(caretAt(layout, 11), { x: 5 + 90, baseline: 28, line: 0 });
});

test("offsetAt picks the nearest line and character, and clamps outside the text", () => {
	const layout = lay("abc\ndef");
	assert.equal(offsetAt(layout, { x: 5 + 14, y: 40 }), 4 + 1);
	assert.equal(offsetAt(layout, { x: -100, y: -100 }), 0);
	assert.equal(offsetAt(layout, { x: 1000, y: 1000 }), 7);
});

test("SVG text is written at the baseline with no dominant-baseline", () => {
	const svg = renderSVG([{ type: "text", ...box, text: "a\nb", fill: "black" }], { width: 200, height: 200, measure });
	assert.doesNotMatch(svg, /dominant-baseline/);
	assert.ok(svg.includes('<text x="5" y="28" '));
	assert.ok(svg.includes('<text x="5" y="40" '));
});
