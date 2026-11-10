// The incremental evaluator reports only ticks that evaluated something, and compares Documents
// by identity where it can.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createEvaluator } from "../core/evaluate.js";
import * as number from "../components/number/number.js";
import * as circle from "../components/circle/circle.js";

const wave = { id: "wave", time: true, schema: {}, inputs: {}, outputs: { x: {} }, transform: (_i, _d, { time }) => ({ x: time }) };
const components = { number, circle, wave };

// Number r feeds circle c's radius over a Reference; w is timed.
const sketch = () => ({
	nodes: {
		r: { component: "number", x: 0, y: 0, data: { value: 30 } },
		c: { component: "circle", x: 0, y: 0, data: { radius: 7 } },
		w: { component: "wave", x: 0, y: 0, data: {} },
	},
	edges: { e1: { from: { node: "r", output: "value" }, to: { node: "c", input: "radius" }, reference: true } },
	variables: {},
	functions: {},
});
const moved = (document, id) => ({ ...document, nodes: { ...document.nodes, [id]: { ...document.nodes[id], x: 99 } } });

function harness(catalog = components) {
	const ticks = [];
	const seen = [];
	const evaluator = createEvaluator(catalog, { schedule: (tick) => ticks.push(tick), onResults: (results) => seen.push(results) });
	const flush = () => ticks.splice(0).forEach((tick) => tick());
	return { evaluator, seen, flush };
}

test("a tick that dirties no node does not call onResults: a position move, an equal Document under new identities", () => {
	const { evaluator, seen, flush } = harness();
	const document = sketch();
	evaluator.update(document);
	flush();
	assert.equal(seen.length, 1);

	evaluator.update(moved(document, "r"));
	flush();
	evaluator.update(structuredClone(document));
	flush();
	assert.equal(seen.length, 1);
	assert.equal(evaluator.results(), seen[0]);
});

test("the first tick, a Component reload, a Clock time change reaching a timed node, and an invalidate still call onResults", () => {
	let invalidate;
	const loading = { ...number, transform: (inputs, data, context) => ((invalidate = context.invalidate), number.transform(inputs, data, context)) };
	const { evaluator, seen, flush } = harness({ ...components, number: loading });
	evaluator.update(sketch());
	flush();
	assert.equal(seen.length, 1);

	evaluator.reload({ ...components, number: loading });
	flush();
	assert.equal(seen.length, 2);

	evaluator.setTime(1);
	flush();
	assert.equal(seen.length, 3);

	invalidate();
	flush();
	assert.equal(seen.length, 4);
});

test("a change in which References are broken reaches the results even when no Transform re-runs", () => {
	let ran = 0;
	const counted = { ...number, transform: (...args) => (ran++, number.transform(...args)) };
	const { evaluator, seen, flush } = harness({ ...components, number: counted });
	const document = sketch();
	// The Reference is broken (kind: a number into a colour), then broken differently (missing).
	const refEdge = (patch) => ({ ...document, edges: { e1: { ...document.edges.e1, ...patch } } });
	evaluator.update(refEdge({ to: { node: "c", input: "fill" } }));
	flush();
	assert.equal(seen.at(-1).c.broken[0].reason, "kind");

	ran = 0;
	const before = seen.length;
	evaluator.update(refEdge({ to: { node: "c", input: "fill" }, from: { node: "r", output: "nope" } }));
	flush();
	assert.equal(ran, 0);
	assert.equal(seen.length, before + 1);
	assert.equal(seen.at(-1).c.broken[0].reason, "missing");
});

test("results of nodes that did not re-evaluate keep their identity across ticks", () => {
	const { evaluator, seen, flush } = harness();
	const document = sketch();
	evaluator.update(document);
	flush();
	const first = seen.at(-1);
	evaluator.update({ ...document, nodes: { ...document.nodes, r: { ...document.nodes.r, data: { value: 31 } } } });
	flush();
	const second = seen.at(-1);
	assert.notEqual(second, first);
	assert.equal(second.w, first.w);
	assert.notEqual(second.r, first.r);
});

// Counts how often JSON.stringify reaches an object.
const watched = (value, counter) => Object.defineProperty(value, "toJSON", { value: function () { counter.n++; return { ...this }; }, enumerable: false });

test("identical edges are not compared again, and identical functions are not stringified", () => {
	const counter = { n: 0 };
	const document = sketch();
	watched(document.edges.e1, counter);
	watched(document.functions, counter);
	const { evaluator, flush } = harness();
	evaluator.update(document);
	flush();

	// A data edit shares `edges` and `functions` with the previous Document.
	counter.n = 0;
	evaluator.update({ ...document, nodes: { ...document.nodes, r: { ...document.nodes.r, data: { value: 31 } } } });
	flush();
	assert.equal(counter.n, 0);
	assert.equal(evaluator.results().c.outputs.marks[0].radius, 31);

	// Control: new edges/functions objects with equal content are compared.
	evaluator.update({ ...document, edges: { e1: watched({ ...document.edges.e1 }, counter) }, functions: watched({}, counter) });
	flush();
	assert.ok(counter.n > 0);
});

test("the shortcuts still notice a change when the edges are shared but a node changed component", () => {
	const { evaluator, flush } = harness();
	const document = sketch();
	evaluator.update(document);
	flush();
	evaluator.update({ ...document, nodes: { ...document.nodes, r: { component: "circle", x: 0, y: 0, data: {} } } });
	flush();
	assert.equal(evaluator.results().c.broken[0].reason, "missing");
	assert.equal(evaluator.results().c.outputs.marks[0].radius, 7);
});
