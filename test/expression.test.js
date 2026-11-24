// Expressions and Field References (ADR 0029): parsing, evaluation, broken References inside them,
// the edits that make, change and move them, undo, and what the Inspector and searches see.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	evaluateExpression,
	expressionError,
	expressionReferences,
	fitExpressionValue,
	formatReference,
	parseExpression,
	renameInExpression,
} from "../core/expression.js";
import { evaluate, brokenReferences } from "../core/evaluate.js";
import { connect, copyNodes, duplicateNodes, editExpression, pasteNodes, removeNodes, renameNode, setExpression } from "../core/edits.js";
import { applyTransaction, applyWithInverse } from "./support/frozen-operations.js";
import { inspect } from "../core/inspector.js";
import { pickReference, searchFields, searchSources } from "../core/reference-search.js";
import { edgeIndex } from "../core/edge-index.js";
import * as number from "../components/number/number.js";
import * as circle from "../components/circle/circle.js";

const components = { number, circle };
const run = (document) => evaluate(document, components, { time: 0 });
const value = (text, refs = {}) => evaluateExpression(parseExpression(text), (ref) => refs[formatReference(ref)]);

// Number r (30) and circles c (x 40, radius 7) and d.
const sketch = () => ({
	nodes: {
		r: { component: "number", x: 0, y: 0, data: { value: 30 } },
		c: { component: "circle", x: 0, y: 0, data: { radius: 7, x: 40 } },
		d: { component: "circle", x: 0, y: 0, data: {} },
	},
	edges: {},
	variables: {},
	functions: {},
});
const withExpression = (text, to = { node: "c", input: "radius" }, document = sketch()) => applyTransaction(document, setExpression(document, { id: "x1", to, expression: text }));

// ---- parsing

test("arithmetic follows the usual precedence, with ^ right-associative and above unary minus", () => {
	assert.equal(value("1+1"), 2);
	assert.equal(value("2 + 3 * 4"), 14);
	assert.equal(value("(2 + 3) * 4"), 20);
	assert.equal(value("2 ^ 3 ^ 2"), 512);
	assert.equal(value("-2 ^ 2"), -4);
	assert.equal(value("10 % 4 - -1"), 3);
	assert.equal(value(".5e1"), 5);
});

test("References are @node.output, @variable and #node.field; names may hold hyphens, others are quoted", () => {
	assert.deepEqual(expressionReferences('@circle-1a.x + @gap - #"my node".radius'), [{ node: "circle-1a", output: "x" }, { variable: "gap" }, { node: "my node", field: "radius" }]);
	assert.equal(formatReference({ node: "my node", output: "x" }), '@"my node".x');
	assert.equal(formatReference({ node: "c", field: "x" }), "#c.x");
});

test("# with hex digits and no dot is a colour; with a name and a dot it is a Field Reference", () => {
	assert.equal(value("#FFF"), "#fff");
	assert.deepEqual(expressionReferences("#fff.x"), [{ node: "fff", field: "x" }]);
	assert.ok(expressionError("#ff"), "two digits are no colour");
});

test("text that doesn't parse gives an error with where it stopped", () => {
	for (const text of ["", "1 +", "(1 + 2", "1 2", "foo", "nope(1)", "min()", "abs(1, 2)", '"open', "@", "@a.", "1 $ 2"]) {
		assert.ok(expressionError(text), `"${text}" should not parse`);
	}
	assert.equal(expressionError("1 +").at, 3);
	assert.equal(expressionError("1+1"), null);
});

test("functions and constants", () => {
	assert.equal(value("max(1, 5, 3) + min(4, 2)"), 7);
	assert.equal(value("round(2.5) + floor(1.9) + ceil(0.1) + abs(-2) + sqrt(9)"), 10);
	assert.ok(Math.abs(value("sin(pi / 2) + cos(0)") - 2) < 1e-9);
	assert.equal(value("rgb(255, 0, 0)"), "#ff0000");
	assert.equal(value("hsl(120, 100, 50)"), "#00ff00");
	assert.equal(value("mix(#000, #fff, 0.5)"), "#808080");
	assert.equal(value("alpha(#ff0000, 0.5)"), "#ff000080");
});

test("+ joins text, and a number joined to text reads as people write it", () => {
	assert.equal(value('"Page " + 3'), "Page 3");
	assert.equal(value('0.1 + 0.2 + "!"'), "0.3!", "left to right: the numbers add first");
	assert.throws(() => value('"a" - 1'), /takes numbers/);
});

test("an Expression has no value while one of its References has none", () => {
	assert.equal(value("@a.x + 1", { "@a.x": undefined }), undefined);
	assert.equal(value("@a.x + 1", { "@a.x": 4 }), 5);
});

test("a result fills an input only when it is of the input's kind", () => {
	assert.deepEqual(fitExpressionValue(3, "number"), { value: 3 });
	assert.deepEqual(fitExpressionValue(1 / 0, "number"), { reason: "value" });
	assert.deepEqual(fitExpressionValue("3", "number"), { reason: "kind" });
	assert.deepEqual(fitExpressionValue(3, "string"), { value: "3" });
	assert.deepEqual(fitExpressionValue("#abc", "colour"), { value: "#abc" });
	assert.deepEqual(fitExpressionValue("red", "colour"), { value: "red" });
	assert.deepEqual(fitExpressionValue("not a colour!", "colour"), { reason: "kind" });
	assert.deepEqual(fitExpressionValue([1], undefined), { value: [1] });
});

test("renaming rewrites only the References to that node, leaving the rest of the text as typed", () => {
	assert.equal(renameInExpression("@c.x+ @cc.x  *#c.radius", "c", "my node"), '@"my node".x+ @cc.x  *#"my node".radius');
});

// ---- evaluation

test("=1+1 and =@r.value + 15 feed the input like a wired value", () => {
	assert.equal(run(withExpression("1+1")).c.inputs.radius, 2);
	const results = run(withExpression("@r.value + 15"));
	assert.equal(results.c.inputs.radius, 45);
	assert.ok(results.c.wired.includes("radius"));
	assert.equal(results.c.broken, undefined);
});

test("an Expression is evaluated after the nodes it reads, wherever they sit in the Document", () => {
	const document = withExpression("@z.value * 2");
	const reordered = { ...document, nodes: { c: document.nodes.c, z: { component: "number", x: 0, y: 0, data: { value: 4 } }, r: document.nodes.r, d: document.nodes.d } };
	assert.equal(run(reordered).c.inputs.radius, 8);
});

test("a Field Reference reads what the node received for the field, else its own value", () => {
	let document = sketch();
	document = applyTransaction(document, connect(document, { id: "f1", from: { node: "c", field: "x" }, to: { node: "d", input: "y" }, reference: true }));
	assert.equal(run(document).d.inputs.y, 40, "c's own x");
	document = withExpression("@r.value * 2", { node: "c", input: "x" }, document);
	assert.equal(run(document).d.inputs.y, 60, "what c receives once an Expression feeds its x");
	assert.equal(run(withExpression("#c.x + #c.radius", { node: "d", input: "x" })).d.inputs.x, 47);
});

test("a Field Reference to a field the node doesn't have, or of another kind, is broken", () => {
	const document = sketch();
	document.edges.f = { from: { node: "c", field: "nope" }, to: { node: "d", input: "x" }, reference: true };
	document.edges.g = { from: { node: "c", field: "fill" }, to: { node: "d", input: "y" }, reference: true };
	assert.deepEqual(brokenReferences(document, components), [["f", "missing"], ["g", "kind"]]);
});

test("a cycle through an Expression is reported, not looped", () => {
	let document = withExpression("@d.marks", { node: "c", input: "radius" });
	document.edges.back = { from: { node: "c", output: "marks" }, to: { node: "d", input: "radius" } };
	const results = run(document);
	assert.match(results.c.error, /cycle/);
});

// ---- broken References inside Expressions

test("an Expression with a missing Reference is broken as a whole and the input keeps its own value", () => {
	const document = withExpression("@gone.value + 15");
	const results = run(document);
	assert.equal(results.c.inputs.radius, 7);
	assert.ok(!results.c.wired.includes("radius"));
	assert.deepEqual(results.c.broken, [{ edge: "x1", input: "radius", reason: "missing" }]);
});

test("deleting a node an Expression reads leaves it broken, and a node of that name brings it back", () => {
	let document = withExpression("@r.value + 15");
	document = applyTransaction(document, removeNodes(document, ["r"]));
	assert.ok(document.edges.x1, "the Expression outlives its source");
	assert.equal(run(document).c.broken[0].reason, "missing");
	document = { ...document, nodes: { ...document.nodes, r: { component: "number", x: 0, y: 0, data: { value: 1 } } } };
	assert.equal(run(document).c.inputs.radius, 16);
});

test("renaming a node rewrites the Expressions that read it, and can bring a broken one back", () => {
	let document = withExpression("@r.value + #r.value");
	document = applyTransaction(document, renameNode(document, "r", "size"));
	assert.equal(document.edges.x1.from.expression, "@size.value + #size.value");
	assert.equal(run(document).c.inputs.radius, 60);
	let broken = withExpression("@later.value");
	broken = applyTransaction(broken, renameNode(broken, "r", "later"));
	assert.equal(run(broken).c.inputs.radius, 30);
});

test("a result that can't fill the input breaks the Expression as kind or value", () => {
	let results = run(withExpression("@r.value / 0"));
	assert.equal(results.c.inputs.radius, 7);
	assert.equal(results.c.broken[0].reason, "value");
	results = run(withExpression('"big"'));
	assert.equal(results.c.broken[0].reason, "kind");
	results = run(withExpression('"#" + "f00"', { node: "c", input: "fill" }));
	assert.equal(results.c.inputs.fill, "#f00");
	assert.equal(results.c.broken, undefined);
});

test("stored text that doesn't parse is broken as syntax", () => {
	const document = sketch();
	document.edges.bad = { from: { expression: "1 +" }, to: { node: "c", input: "radius" }, reference: true };
	assert.equal(run(document).c.broken[0].reason, "syntax");
});

// ---- edits and undo

test("setting an Expression replaces what fed the input, refuses text that doesn't parse, and undoes in one step", () => {
	const document = sketch();
	document.edges.e = { from: { node: "r", output: "value" }, to: { node: "c", input: "radius" }, order: "a0" };
	assert.throws(() => setExpression(document, { id: "x", to: { node: "c", input: "radius" }, expression: "1 +" }), /doesn't parse/);
	const transaction = setExpression(document, { id: "x", to: { node: "c", input: "radius" }, expression: "@r.value + 1" });
	const { document: after, inverse } = applyWithInverse(document, transaction.operations);
	assert.deepEqual(Object.keys(after.edges), ["x"]);
	assert.deepEqual(after.edges.x, { from: { expression: "@r.value + 1" }, to: { node: "c", input: "radius" }, reference: true, order: "a0" });
	assert.deepEqual(applyWithInverse(after, inverse).document, document);
});

test("editing an Expression's text is one set, undone in one step", () => {
	const document = withExpression("1+1");
	const transaction = editExpression(document, "x1", "2*3");
	assert.equal(transaction.operations.length, 1);
	const { document: after, inverse } = applyWithInverse(document, transaction.operations);
	assert.equal(run(after).c.inputs.radius, 6);
	assert.deepEqual(applyWithInverse(after, inverse).document, document);
	assert.throws(() => editExpression(document, "x1", "2*"), /doesn't parse/);
});

test("agents make an Expression with connect, from: { expression }", () => {
	const document = sketch();
	const after = applyTransaction(document, connect(document, { id: "a", from: { expression: "@r.value" }, to: { node: "c", input: "radius" }, reference: true }));
	assert.equal(run(after).c.inputs.radius, 30);
	assert.throws(() => connect(document, { id: "a", from: { expression: "@" }, to: { node: "c", input: "radius" } }), /doesn't parse/);
});

test("copying and pasting a node carries its Expression, pointing at copied nodes' copies", () => {
	const document = withExpression("@r.value + @c.marks", { node: "d", input: "radius" });
	const clipboard = copyNodes(document, ["c", "d"]);
	let n = 0;
	const { transaction } = pasteNodes(document, clipboard, { dx: 10, dy: 10, newId: () => `p${++n}` });
	const pasted = Object.values(applyTransaction(document, transaction).edges).find((edge) => edge.to.node === "p2");
	assert.deepEqual(pasted.from, { expression: "@r.value + @p1.marks" });
});

test("duplicating a node keeps its Expression without a node key on the source", () => {
	const document = withExpression("@r.value");
	let n = 0;
	const { transaction } = duplicateNodes(document, ["c"], { dx: 10, dy: 10, newId: () => `k${++n}` });
	const copy = Object.values(applyTransaction(document, transaction).edges).find((edge) => edge.to.node !== "c");
	assert.deepEqual(copy.from, { expression: "@r.value" });
});

// ---- the Inspector, searches and Focus

test("the Inspector shows an Expression's row as wired with its =text, and a broken one with the reason", () => {
	let document = withExpression("@r.value + 15");
	let [row] = inspect(document, components, ["c"], run(document)).find((entry) => entry.name === "radius").rows;
	assert.equal(row.wired, true);
	assert.equal(row.source, "=@r.value + 15");
	assert.equal(row.expression, "@r.value + 15");
	assert.equal(row.value, 45);
	document = withExpression("@r.value / 0");
	[row] = inspect(document, components, ["c"], run(document)).find((entry) => entry.name === "radius").rows;
	assert.equal(row.wired, false);
	assert.equal(row.broken, "value");
	assert.equal(row.value, 7);
	assert.match(row.message, /usable number/);
});

test("the # search lists nodes' fields of the input's kind, and picking one makes a Field Reference", () => {
	const document = sketch();
	const found = searchFields(document, components, { node: "d", input: "x" }, "c.");
	assert.deepEqual(found.map((node) => node.id), ["c"]);
	assert.ok(found[0].fields.includes("x") && !found[0].fields.includes("fill"));
	const { operations } = pickReference(document, { node: "d", input: "x" }, { node: "c", field: "x" }, { id: "p" });
	assert.equal(run(applyTransaction(document, { operations })).d.inputs.x, 40);
});

test("inside an Expression the search lists outputs of every kind an Expression reads", () => {
	const document = sketch();
	const plain = searchSources(document, components, { node: "c", input: "fill" }, "r");
	const wide = searchSources(document, components, { node: "c", input: "fill" }, "r", { kinds: ["number", "string", "colour"] });
	assert.deepEqual([plain.length, wide.length], [0, 1]);
});

test("Focus counts the nodes an Expression reads as its input's neighbours", () => {
	const document = withExpression("@r.value + 1");
	const index = edgeIndex(document.edges, Object.keys(document.nodes));
	assert.deepEqual(index.neighbours("c", "in"), ["r"]);
	assert.deepEqual(index.neighbours("r", "out"), ["c"]);
});
