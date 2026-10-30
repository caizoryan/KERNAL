import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import { connect } from "../core/edits.js";
import { applyTransaction } from "../core/operations.js";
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
	assert.deepEqual(made.edges.e1, reference);
	assert.equal(connect(made, { id: "e2", from: reference.from, to: reference.to, reference: true }).operations.length, 0);
	const plain = connect(base, { id: "e1", from: reference.from, to: reference.to });
	assert.equal("reference" in plain.operations[0].value, false);
});

test("Focus counts a Reference as a connection both ways", () => {
	assert.deepEqual([...focusSet(document(1), ["r"], 2)].sort(), ["c", "r"]);
	assert.deepEqual([...focusSet(document(1), ["c"], 2)].sort(), ["c", "r"]);
});
