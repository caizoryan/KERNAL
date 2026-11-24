import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, createEvaluator } from "../core/evaluate.js";
import { connect } from "../core/edits.js";
import { applyTransaction } from "./support/frozen-operations.js";
import { focusSet } from "../core/focus.js";
import * as number from "../components/number/number.js";
import * as circle from "../components/circle/circle.js";

const components = { number, circle };
const reference = { from: { node: "r", output: "value" }, to: { node: "c", input: "radius" }, reference: true };
const document = (value) => ({
	nodes: {
		r: { component: "number", x: 0, y: 0, data: { value } },
		c: { component: "circle", x: 0, y: 0, data: { x: 0, y: 0, radius: 1 } },
	},
	edges: { e1: reference },
	variables: {},
	functions: {},
});

test("a Reference feeds its input: the downstream output changes with the source", () => {
	const radius = (value) => evaluate(document(value), components, { time: 0 }).c.outputs.marks[0].radius;
	assert.equal(radius(30), 30);
	assert.equal(radius(12), 12);
	assert.ok(evaluate(document(30), components, { time: 0 }).c.wired.includes("radius"));
});

test("connect with reference: true stores a Reference, and a drawn edge carries no flag", () => {
	const base = document(5);
	delete base.edges.e1;
	const edit = connect(base, { id: "e1", from: reference.from, to: reference.to, reference: true });
	const made = applyTransaction(base, edit);
	assert.deepEqual(made.edges.e1, { ...reference, order: "V" });
	assert.equal(connect(made, { id: "e2", from: reference.from, to: reference.to, reference: true }).operations.length, 0);
	const plain = connect(base, { id: "e1", from: reference.from, to: reference.to });
	assert.equal("reference" in plain.operations[0].value, false);
});

test("Focus counts a Reference as a connection both ways", () => {
	assert.deepEqual([...focusSet(document(1), ["r"], 2)].sort(), ["c", "r"]);
	assert.deepEqual([...focusSet(document(1), ["c"], 2)].sort(), ["c", "r"]);
});

// A Reference from a Variable: `from: { variable }` delivers what the writer of that name receives.
const variableDocument = (value) => ({
	nodes: {
		s: { component: "number", x: 0, y: 0, data: { value } },
		w: { component: "create-variable", x: 0, y: 0, data: { name: "size" } },
		c: { component: "circle", x: 0, y: 0, data: { x: 0, y: 0, radius: 1 } },
	},
	edges: {
		e1: { from: { node: "s", output: "value" }, to: { node: "w", input: "value" } },
		e2: { from: { variable: "size" }, to: { node: "c", input: "radius" }, reference: true },
	},
	variables: {},
	functions: {},
});
const withVariables = { ...components, "create-variable": await import("../components/create-variable.js") };

test("a Reference from a Variable feeds its input and follows the writer's value", () => {
	const radius = (value, order) => {
		const document = variableDocument(value);
		// even when the reader is listed before the writer, it evaluates after it
		if (order === "reversed") document.nodes = Object.fromEntries(Object.entries(document.nodes).reverse());
		const result = evaluate(document, withVariables, { time: 0 });
		return [result.c.outputs.marks[0].radius, result.c.wired];
	};
	assert.deepEqual(radius(30), [30, ["radius"]]);
	assert.deepEqual(radius(12), [12, ["radius"]]);
	assert.deepEqual(radius(7, "reversed"), [7, ["radius"]]);
});

test("a Reference from a Variable with no writer leaves the input on its node data", () => {
	const document = variableDocument(30);
	delete document.nodes.w;
	delete document.edges.e1;
	const result = evaluate(document, withVariables, { time: 0 });
	assert.equal(result.c.outputs.marks[0].radius, 1);
	assert.deepEqual(result.c.wired, []);
});

test("the evaluator re-evaluates a Variable Reference's input when the writer's value changes", () => {
	const ticks = [];
	const evaluator = createEvaluator(withVariables, { schedule: (tick) => ticks.push(tick) });
	evaluator.update(variableDocument(30));
	ticks.shift()();
	assert.equal(evaluator.results().c.outputs.marks[0].radius, 30);
	evaluator.update(variableDocument(44));
	ticks.shift()();
	assert.equal(evaluator.results().c.outputs.marks[0].radius, 44);
});

test("connect with from: { variable } stores a Reference", () => {
	const base = variableDocument(1);
	delete base.edges.e2;
	const to = { node: "c", input: "radius" };
	const made = applyTransaction(base, connect(base, { id: "e2", from: { variable: "size" }, to, reference: true }));
	assert.deepEqual(made.edges.e2, { from: { variable: "size" }, to, reference: true, order: "V" });
});

test("connect refuses a Variable source that isn't a Reference or has no target input, saying why", () => {
	const base = variableDocument(1);
	delete base.edges.e2;
	assert.throws(() => connect(base, { id: "e2", from: { variable: "size" }, to: { node: "c", input: "radius" } }), /reference/i);
	assert.throws(() => connect(base, { id: "e2", from: { variable: "size" }, to: { node: "c" }, reference: true }), /input/i);
});
