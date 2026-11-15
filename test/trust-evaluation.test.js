// Declined nodes are marked not run, and the rest of the graph evaluates; nodes fed by a declined
// node see no value from it (ADR 0023, principle 8).

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import { notRunFailures } from "../core/trust.js";

const number = { id: "number", schema: { value: { kind: "number", default: 1 } }, inputs: {}, outputs: { value: {} }, transform: (_i, data) => ({ value: data.value }) };
const sum = {
	id: "sum",
	schema: {},
	inputs: { items: { kind: "number", collect: true } },
	outputs: { total: {} },
	transform: (inputs) => ({ total: (inputs.items ?? []).reduce((a, b) => a + b, 0) }),
};
const node = (component, data = {}) => ({ component, x: 0, y: 0, data });
const edge = (from, to) => ({ from: { node: from, output: "value" }, to: { node: to, input: "items" } });

const document = {
	nodes: { mine: node("core/number", { value: 2 }), theirs: node("bob/number", { value: 40 }), total: node("core/sum") },
	edges: { e1: edge("mine", "total"), e2: edge("theirs", "total") },
	variables: {},
	functions: {},
};
// What the page has after the gate: the declined component is not loaded, only reported.
const components = { "core/number": number, "core/sum": sum };
const failures = notRunFailures({ "bob/number": { account: "bob", version: "b".repeat(64) } });

test("a declined component's nodes show as not run, naming whose code it is", () => {
	const results = evaluate(document, components, { failures });
	assert.match(results.theirs.error, /not run/);
	assert.match(results.theirs.error, /bob/);
	assert.equal(results.theirs.outputs, undefined);
});

test("the rest of the graph evaluates, and downstream nodes see no value from a declined node", () => {
	const results = evaluate(document, components, { failures });
	assert.deepEqual(results.mine.outputs, { value: 2 });
	assert.deepEqual(results.total.outputs, { total: 2 }, "40 never arrives");
});
