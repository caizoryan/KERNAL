import { test } from "node:test";
import assert from "node:assert/strict";
import { parseExpression, evaluateExpression, expressionError, expressionReferences, rewriteReferences, renameInExpression, formatReference, ExpressionError, compileGraph, evaluateGraph, applyTransaction, renameNode } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";

const run = (text, refs = {}) => evaluateExpression(parseExpression(text), (ref) => refs[formatReference(ref)]);

test("literals, arithmetic, precedence and constants", () => {
	assert.equal(run("1 + 2 * 3"), 7);
	assert.equal(run("(1 + 2) * 3"), 9);
	assert.equal(run("-2 ^ 2"), -4);
	assert.equal(run("10 % 4 + pi * 0"), 2);
	assert.equal(run('"a" + 1.5'), "a1.5");
	assert.equal(run("#ff0000"), "#ff0000");
});

test("references @node.output and #node.field, with quoting", () => {
	assert.equal(run("@c-1.x + 15", { "@c-1.x": 5 }), 20);
	assert.equal(run("#c.size * 2", { "#c.size": 4 }), 8);
	assert.equal(run('@"my node".x', { '@"my node".x': 3 }), 3);
	assert.deepEqual(expressionReferences("@a.x + #b.y"), [{ node: "a", output: "x" }, { node: "b", field: "y" }]);
	assert.equal(run("@a.x", { "@a.x": undefined }), undefined);
});

test("built-in math and colour functions", () => {
	assert.equal(run("max(1, 5, 3) + min(4, 2) + abs(-1) + round(1.6) + floor(1.9) + ceil(1.1) + sqrt(9)"), 5 + 2 + 1 + 2 + 1 + 2 + 3);
	assert.equal(run("rgb(255, 0, 0)"), "#ff0000");
	assert.equal(run("hsl(0, 100, 50)"), "#ff0000");
	assert.equal(run("mix(#000000, #ffffff, 1)"), "#ffffff");
	assert.equal(run("alpha(#ff0000, 0.5)"), "#ff000080");
});

test("syntax problems are ExpressionErrors; kind problems carry reason kind", () => {
	for (const bad of ["", "1 +", "foo(1)", "@a", "min()", "#12", "(1", '"x', "bar"]) assert.ok(expressionError(bad), bad);
	assert.throws(() => run('"a" * 2'), (e) => e instanceof ExpressionError && e.reason === "kind");
	assert.throws(() => run("sqrt(#fff)"), (e) => e.reason === "kind");
});

test("rewriting references", () => {
	assert.equal(renameInExpression("@a.x + #a.y + @b.x", "a", "z"), "@z.x + #z.y + @b.x");
	assert.equal(rewriteReferences("not (valid", () => ({ node: "q", output: "x" })), "not (valid");
	assert.equal(renameInExpression("@a.x", "a", "my node"), '@"my node".x');
});

// ---- Expressions inside a graph: pass-through, fallbacks, reconnect ----
const comps = {
	"t/num": { schema: { value: { kind: "number", default: 0 } }, transform: (i, d) => ({ value: i.value ?? d.value }) },
	"t/str": { schema: { value: { kind: "string", default: "" } }, transform: (i, d) => ({ value: i.value ?? d.value }) },
	"t/shape": { schema: { size: { kind: "number", default: 1 } }, transform: (i, d) => ({ marks: [{ size: i.size ?? d.size }] }) },
	"t/frame": { schema: { marks: { kind: "marks" }, n: { kind: "number", default: -1 } }, transform: (i, d) => ({ seen: i.marks, n: i.n ?? d.n }) },
};
const node = (component, data = {}) => ({ component, x: 0, y: 0, data });
const expr = (text, node_, input) => ({ from: { expression: text }, to: { node: node_, input } });
const evalDoc = (document) => evaluateGraph(compileGraph(document, comps), { document, components: comps });

test("an Expression feeds an input; a bare reference passes marks through", () => {
	const d = deepFreeze({ nodes: { s: node("t/shape", { size: 7 }), f: node("t/frame"), n: node("t/num", { value: 3 }) }, edges: { e1: expr("@s.marks", "f", "marks"), e2: expr("@n.value * 2 + #s.size", "f", "n") } });
	const { outputs, results } = evalDoc(d);
	assert.deepEqual(outputs.f.seen, [{ size: 7 }]);
	assert.equal(outputs.f.n, 13);
	assert.deepEqual(results.f.broken, []);
});

test("each fallback reason reports and falls back to the node's data", () => {
	const cases = [
		["syntax", "1 +", "n"],
		["missing", "@ghost.value", "n"],
		["kind", '"abc" * 2', "n"],
		["value", "1 / 0", "n"],
		["kind", "@s.marks", "n"], // marks into a number input: arithmetic-free but wrong kind
	];
	for (const [reason, text, input] of cases) {
		const d = deepFreeze({ nodes: { s: node("t/shape"), f: node("t/frame", { n: 42 }) }, edges: { e: expr(text, "f", input) } });
		const { outputs, results } = evalDoc(d);
		assert.equal(results.f.broken.length, 1, text);
		assert.equal(results.f.broken[0].reason, reason, text);
		assert.equal(outputs.f.n, 42, text);
	}
});

test("a broken Expression reconnects when the referenced node is created or renamed", () => {
	let d = deepFreeze({ nodes: { f: node("t/frame", { n: 1 }) }, edges: { e: expr("@later.value + 1", "f", "n") } });
	assert.equal(evalDoc(d).results.f.broken[0].reason, "missing");
	// created
	d = deepFreeze(applyTransaction(d, { operations: [{ type: "insert", path: ["nodes", "later"], value: node("t/num", { value: 9 }) }] }));
	let r = evalDoc(d);
	assert.equal(r.outputs.f.n, 10);
	assert.deepEqual(r.results.f.broken, []);
	// renamed away: the Expression follows the rename and keeps working
	d = deepFreeze(applyTransaction(d, renameNode(d, "later", "now")));
	assert.equal(d.edges.e.from.expression, "@now.value + 1");
	assert.equal(evalDoc(d).outputs.f.n, 10);
	// a different node renamed *to* the missing name reconnects a dangling Expression
	let dangling = deepFreeze({ nodes: { f: node("t/frame", { n: 1 }), x: node("t/num", { value: 4 }) }, edges: { e: expr("@y.value", "f", "n") } });
	assert.equal(evalDoc(dangling).outputs.f.n, 1);
	dangling = deepFreeze(applyTransaction(dangling, renameNode(dangling, "x", "y")));
	assert.equal(evalDoc(dangling).outputs.f.n, 4);
});
