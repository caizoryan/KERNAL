import { test } from "node:test";
import assert from "node:assert/strict";
import * as shapeWrap from "../components/shape-wrap/shape-wrap.js";
import { gaps, shapeRings } from "../components/shape-wrap/shape-wrap.js";

const rect = (x, y, width, height) => ({ type: "rect", x, y, width, height });
const words = (n) => Array.from({ length: n }, (_, i) => `w${i % 10}`).join(" ");
// In node widths are estimated at half an em per character: "w0" at 10pt is 10 points wide.
const run = (inputs, data = {}, context = {}) =>
	shapeWrap.transform(inputs, { ...Object.fromEntries(Object.entries(shapeWrap.schema).map(([k, f]) => [k, f.default])), ...data }, context).marks;
const joined = (marks) => marks.map((m) => m.text).join(" ");

test("around: a band crossing the shape splits into the gaps on either side", () => {
	const rings = shapeRings([rect(40, 0, 20, 100)]);
	assert.deepEqual(gaps(rings, 10, 20, { mode: "around", offset: 5, left: 0, right: 100 }), [[0, 35], [65, 100]]);
	// Above the shape the whole width is open.
	assert.deepEqual(gaps(rings, -30, -20, { mode: "around", offset: 5, left: 0, right: 100 }), [[0, 100]]);
});

test("inside: only where the whole band is inside counts, offset in from the outline", () => {
	// A triangle pointing up: lower bands are wider, and the narrow top of a band is what limits it.
	const rings = shapeRings([{ type: "polygon", points: [{ x: 50, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] }]);
	const [[l, r]] = gaps(rings, 50, 60, { mode: "inside", offset: 0 });
	assert.ok(Math.abs(l - 25) < 0.01 && Math.abs(r - 75) < 0.01);
	const [[l2, r2]] = gaps(rings, 50, 60, { mode: "inside", offset: 2 });
	assert.ok(l2 > l && r2 < r);
	// A ring with a hole splits the band in two.
	const ring = shapeRings([rect(0, 0, 100, 100)]).concat(shapeRings([rect(40, 0, 20, 100)]).map((r) => [...r].reverse()));
	assert.equal(gaps(ring, 10, 20, { mode: "inside", offset: 0 }).length, 2);
});

test("around: lines avoid the shape and keep every word in order", () => {
	const marks = run({ shape: [[rect(40, 0, 20, 100)]], text: words(100), x: 0, y: 0, width: 100, height: 300, fontSize: 10, offset: 5 }, {}, { wired: ["text"] });
	assert.equal(joined(marks), words(100));
	for (const mark of marks.filter((m) => m.y + 10 > -5 && m.y < 105)) assert.ok(mark.x + mark.width <= 35 + 1e-6 || mark.x >= 65 - 1e-6, `${mark.x}`);
	assert.ok(marks.some((m) => m.y >= 110 && m.width > 60), "below the shape lines run full width");
});

test("inside: every line sits inside the shape", () => {
	const marks = run({ shape: [[{ type: "circle", x: 100, y: 100, radius: 80 }]], text: words(200), fontSize: 10 }, { mode: "inside", offset: 0 }, { wired: ["text"] });
	assert.ok(marks.length > 5);
	for (const m of marks) {
		const used = m.text.length * 5;
		for (const [px, py] of [[m.x, m.y], [m.x + used, m.y], [m.x, m.y + 10], [m.x + used, m.y + 10]]) assert.ok(Math.hypot(px - 100, py - 100) <= 80.5, `${m.text} at ${px},${py}`);
	}
	// Too much text: what doesn't fit is dropped, nothing is placed below the circle.
	assert.ok(marks.every((m) => m.y + 10 <= 180.01));
});

test("text comes from a text node's marks, its style and Runs kept", () => {
	const textMark = { type: "text", x: 0, y: 0, width: 50, height: 50, text: "", fontSize: 8, fontFamily: "Georgia", fill: "red", runs: [{ text: "plain " }, { text: "bold words", weight: 700 }] };
	const marks = run({ shape: [], marks: [[textMark]], x: 0, y: 0, width: 400, height: 100 });
	assert.equal(marks.length, 1);
	assert.equal(marks[0].text, "plain bold words");
	assert.equal(marks[0].fontFamily, "Georgia");
	assert.equal(marks[0].fill, "red");
	assert.equal(marks[0].fontSize, 8);
	assert.deepEqual(marks[0].runs, [{ text: "plain " }, { text: "bold words", weight: 700 }]);
	// The node's own field overrides the mark's style.
	assert.equal(run({ shape: [], marks: [[textMark]], fill: "blue" })[0].fill, "blue");
});

test("paragraph breaks start new lines; empty paragraphs leave a blank line", () => {
	const marks = run({ shape: [], text: "a\n\nb", x: 0, y: 0, width: 100, height: 100, fontSize: 10, leading: 12 }, {}, { wired: ["text"] });
	assert.deepEqual(marks.map((m) => [m.text, m.y]), [["a", 0], ["b", 24]]);
});

test("align places each line within its gap", () => {
	const [mark] = run({ shape: [], text: "ab", x: 0, y: 0, width: 100, height: 20, fontSize: 10 }, { align: "right" }, { wired: ["text"] });
	assert.equal(mark.x, 90);
	const [centred] = run({ shape: [], text: "ab", x: 0, y: 0, width: 100, height: 20, fontSize: 10 }, { align: "center" }, { wired: ["text"] });
	assert.equal(centred.x, 45);
});

test("a word too wide for any gap is set alone in the widest rather than lost", () => {
	const marks = run({ shape: [], text: "a enormousword b", x: 0, y: 0, width: 30, height: 100, fontSize: 10 }, { minWidth: 0 }, { wired: ["text"] });
	assert.deepEqual(marks.map((m) => m.text), ["a", "enormousword", "b"]);
});

test("nothing to set or nothing to fill inside gives no marks", () => {
	assert.deepEqual(run({ shape: [], text: "" }), []);
	assert.deepEqual(run({ shape: [], text: "hello" }, { mode: "inside" }, { wired: ["text"] }), []);
});

test("break letters: lines break mid-word, fill their gap and keep every letter in order", () => {
	const text = "abcdefghij klmnopqrst uvwxyz";
	const inputs = { shape: [], text, x: 0, y: 0, width: 40, height: 300, fontSize: 10 };
	const byWord = run(inputs, {}, { wired: ["text"] });
	const byLetter = run(inputs, { break: "letters" }, { wired: ["text"] });
	// At 5 points a letter, a 40 point line holds 8 letters: words of 10 overflow alone.
	assert.ok(byWord.some((m) => m.text === "abcdefghij"));
	assert.deepEqual(byLetter.map((m) => m.text), ["abcdefgh", "ij klmno", "pqrst uv", "wxyz"]);
	assert.equal(byLetter.map((m) => m.text).join("").replace(/ /g, ""), text.replace(/ /g, ""));
});
