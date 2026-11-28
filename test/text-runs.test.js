import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutText, caretAt, offsetAt } from "../app/renderers/text-layout.js";
import { renderSVG } from "../app/renderers/svg.js";
import { runsError, fieldError, operationsError } from "../core/field-kinds.js";
import * as text from "../components/text/text.js";
import { createAgentTools } from "../agent/tools.js";
import { createMemoryDocuments } from "./support/memory-documents.js";

// A character is half an em wide (in the font's own size) and the ascent is 0.8em.
const sizeOf = (font) => parseFloat(font.match(/([\d.]+)px/)[1]);
const measure = (str, font) => (str.length * sizeOf(font)) / 2;
measure.ascent = (font) => 0.8 * sizeOf(font);
const box = { x: 0, y: 0, fontSize: 10, width: 1000, height: 1000, fill: "black" };
const lay = (runs, extra) => layoutText({ ...box, text: runs.map((r) => r.text).join(""), runs, ...extra }, measure);

test("segments take their run's style over the node's and sit side by side on one baseline", () => {
	const { lines } = lay([{ text: "ab" }, { text: "cd", weight: 700, fill: "red", fontSize: 20 }, { text: "e", fontStyle: "italic" }]);
	assert.equal(lines.length, 1);
	const [a, b, c] = lines[0].segments;
	assert.deepEqual([a.text, a.x, a.fontSize, a.fill, a.font], ["ab", 0, 10, "black", "10px sans-serif"]);
	assert.deepEqual([b.text, b.x, b.fontSize, b.fill, b.font], ["cd", 10, 20, "red", "700 20px sans-serif"]);
	assert.deepEqual([c.text, c.x, c.font, c.start, c.end], ["e", 30, "italic 10px sans-serif", 4, 5]);
	assert.equal(lines[0].width, 35);
	assert.equal(lines[0].baseline, 16, "the largest ascent in the line (0.8 * 20)");
});

test("a changed node fill recolours only runs without their own", () => {
	const runs = [{ text: "a" }, { text: "b", fill: "red" }];
	const fills = (fill) => lay(runs, { fill }).lines[0].segments.map((s) => s.fill);
	assert.deepEqual(fills("blue"), ["blue", "red"]);
});

test("the next baseline is the largest leading among the line's runs; a run without one uses the node's", () => {
	const { lines } = lay([{ text: "aa\nbb" }, { text: "xx", leading: 30 }, { text: "\ncc" }], { leading: 12 });
	assert.deepEqual(lines.map((line) => line.text), ["aa", "bbxx", "cc"]);
	assert.deepEqual(lines.map((line) => line.baseline), [8, 8 + 30, 8 + 30 + 12]);
});

test("the node's leading defaults to its font size", () => {
	const { lines } = lay([{ text: "a\nb" }]);
	assert.deepEqual(lines.map((line) => line.baseline), [8, 18]);
});

test("wrapping measures each run in its own font and can fall inside a run", () => {
	// "aaa " is 20 wide at 10px; "bbb" at 20px is 30 wide. Box 40: the second word wraps.
	const { lines } = lay([{ text: "aaa " }, { text: "bbb ccc", fontSize: 20 }], { width: 40 });
	assert.deepEqual(lines.map((line) => line.text), ["aaa", "bbb", "ccc"]);
	assert.deepEqual(lines[1].segments.map((s) => [s.text, s.start, s.end]), [["bbb", 4, 7]]);
	// A run without leading uses the node's (10), whatever its size.
	assert.deepEqual(lines.map((line) => line.baseline), [8, 18, 28]);
});

test("a line's own extent decides whether it is dropped; the first line is always kept", () => {
	// A 20px line needs 20 of height from its em-box top (the second one's top is at 10).
	const big = lay([{ text: "a\nb", fontSize: 20 }], { height: 5 });
	assert.equal(big.lines.length, 1);
	const two = lay([{ text: "a\nb", fontSize: 20 }], { height: 40 });
	assert.equal(two.lines.length, 2);
	assert.equal(lay([{ text: "a\nb", fontSize: 20 }], { height: 29 }).lines.length, 1);
});

test("trailing spaces at a paragraph end keep their caret positions but not their alignment width", () => {
	const centred = lay([{ text: "ab  " }], { align: "center", x: 50, width: Infinity });
	assert.equal(centred.lines[0].width, 10);
	assert.equal(centred.lines[0].x, 45);
	assert.equal(centred.lines[0].text, "ab  ");
	assert.equal(caretAt(centred, 4).x, 45 + 20);
	const right = lay([{ text: "ab " }], { align: "right", x: 50, width: Infinity });
	assert.equal(right.lines[0].x, 40);
});

test("caretAt and offsetAt work across segments", () => {
	const layout = lay([{ text: "ab" }, { text: "cd", fontSize: 20 }]);
	assert.equal(caretAt(layout, 1).x, 5);
	assert.equal(caretAt(layout, 3).x, 10 + 10);
	assert.equal(offsetAt(layout, { x: 19, y: 0 }), 3);
	assert.equal(offsetAt(layout, { x: 4, y: 0 }), 1);
	for (let offset = 0; offset <= 4; offset++) assert.equal(offsetAt(layout, { x: caretAt(layout, offset).x, y: 0 }), offset);
});

test("the SVG writes one <text> per line with a <tspan> per run, each with its own x, font and fill", () => {
	const svg = renderSVG(
		[{ ...box, type: "text", text: "ab cd", runs: [{ text: "ab " }, { text: "cd", fontSize: 20, weight: 700, fontStyle: "italic", fill: "red", fontFamily: "serif" }] }],
		{ width: 100, height: 100, measure }
	);
	assert.equal(svg.match(/<text /g).length, 1);
	assert.ok(svg.includes('<tspan x="0" font-size="10" font-family="sans-serif" fill="black">ab </tspan>'));
	assert.ok(svg.includes('<tspan x="15" font-size="20" font-family="serif" font-weight="700" font-style="italic" fill="red">cd</tspan>'));
	assert.ok(svg.includes('<text x="0" y="16" '));
});

test("a node without runs writes no <tspan>", () => {
	const svg = renderSVG([{ ...box, type: "text", text: "ab" }], { width: 100, height: 100, measure });
	assert.ok(!svg.includes("tspan"));
	assert.ok(svg.includes(">ab</text>"));
});

test("the text component carries valid runs on its mark, with text as their concatenation", () => {
	const inputs = { x: 0, y: 0, width: 100, height: 100, text: "ignored", fontSize: 10, fontFamily: "serif", fill: "black" };
	const runs = [{ text: "ab" }, { text: "cd", weight: 700 }];
	const [mark] = text.transform(inputs, { runs }).marks;
	assert.deepEqual(mark.runs, runs);
	assert.equal(mark.text, "abcd");
	const [plain] = text.transform(inputs, {}).marks;
	assert.equal("runs" in plain, false);
	assert.equal(plain.text, "ignored");
	assert.equal("runs" in text.transform(inputs, { runs: [] }).marks[0], false);
	assert.equal("runs" in text.transform(inputs, { runs: [{ text: 4 }] }).marks[0], false);
	assert.equal(text.schema.runs.kind, "runs");
});

test("runs validate as a list of objects with string text and only the allowed style keys", () => {
	assert.equal(runsError([]), null);
	assert.equal(runsError([{ text: "a", weight: 700, fontStyle: "italic", fill: "red", fontFamily: "serif", fontSize: 12, leading: 14 }]), null);
	assert.match(runsError("a"), /list/);
	assert.match(runsError([null]), /object/);
	assert.match(runsError([{ weight: 700 }]), /text/);
	assert.match(runsError([{ text: 1 }]), /text/);
	assert.match(runsError([{ text: "a", colour: "red" }]), /colour/);
	assert.match(runsError([{ text: "a", fontStyle: "oblique" }]), /fontStyle/);
	assert.match(runsError([{ text: "a", fontSize: "big" }]), /fontSize/);
	assert.equal(fieldError({ kind: "number" }, "anything"), null);
	assert.match(fieldError({ kind: "runs" }, {}), /list/);
});

test("operations writing a runs field are checked against the node's component", () => {
	const components = [text];
	const document = { nodes: { t: { component: "text", data: {} } } };
	const set = (path, value) => ({ type: "set", path, value });
	assert.equal(operationsError(document, components, [set(["nodes", "t", "data", "runs"], [{ text: "a" }])]), null);
	assert.match(operationsError(document, components, [set(["nodes", "t", "data", "runs"], [{ text: 1 }])]), /runs/);
	assert.match(operationsError(document, components, [set(["nodes", "t", "data"], { runs: "x" })]), /runs/);
	assert.match(operationsError(document, components, [{ type: "insert", path: ["nodes", "u"], value: { component: "text", data: { runs: [{}] } } }]), /runs/);
	assert.match(operationsError(document, components, [{ type: "insert", path: ["nodes", "u"], value: { component: "text", data: {} } }, set(["nodes", "u", "data", "runs"], 3)]), /runs/);
	assert.equal(operationsError(document, components, [set(["nodes", "t", "data", "fill"], 3)]), null);
});

test("apply_transaction sets runs and rejects a malformed value; get_document shows them", async () => {
	const documents = createMemoryDocuments({ send() {} });
	await documents.create("sketch");
	const tools = createAgentTools({ documents, views: {}, results: {}, listComponents: () => ({ components: [text], failures: {} }) });
	await tools.applyTransaction("sketch", { name: "add", operations: [{ type: "insert", path: ["nodes", "t"], value: { component: "text", x: 0, y: 0, data: {} } }] });
	await tools.applyTransaction("sketch", { name: "style", operations: [{ type: "insert", path: ["nodes", "t", "data", "runs"], value: [{ text: "hi", weight: 700 }] }] });
	assert.deepEqual((await tools.getDocument("sketch")).nodes.t.data.runs, [{ text: "hi", weight: 700 }]);
	await assert.rejects(tools.applyTransaction("sketch", { name: "bad", operations: [{ type: "set", path: ["nodes", "t", "data", "runs"], value: [{ text: 5 }] }] }), /runs\[0\]\.text/);
	assert.deepEqual((await tools.getDocument("sketch")).nodes.t.data.runs, [{ text: "hi", weight: 700 }]);
});
