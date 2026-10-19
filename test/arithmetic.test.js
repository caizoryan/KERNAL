import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as add from "../components/add/add.js";
import * as mul from "../components/mul/mul.js";
import { id as numberId, schema, inputs, outputs, transform } from "../components/number.js";

const number = { id: numberId, schema, inputs, outputs, transform };
const run = (component, data, wired = []) => {
	const nodes = { n: { component, data }, ...Object.fromEntries(wired.map((value, i) => [`s${i}`, { component: "number", data: { value } }])) };
	const edges = Object.fromEntries(wired.map((_, i) => [`e${i}`, { from: { node: `s${i}`, output: "value" }, to: { node: "n", input: "value" } }]));
	return evaluate({ nodes, edges, variables: {}, functions: {} }, { add, mul, number }).n.outputs;
};

test("add outputs its amount plus every wired value, and the amount alone with nothing wired", () => {
	assert.deepEqual(run("add", { amount: 5 }, [1, 2, 3]), { value: 11 });
	assert.deepEqual(run("add", { amount: 5 }), { value: 5 });
	assert.deepEqual(run("add", {}, [4]), { value: 4 });
});

test("mul outputs its amount times every wired value, and the amount alone with nothing wired", () => {
	assert.deepEqual(run("mul", { amount: 2 }, [3, 4]), { value: 24 });
	assert.deepEqual(run("mul", { amount: 0.5 }), { value: 0.5 });
	assert.deepEqual(run("mul", {}, [7]), { value: 7 });
});

test("add and mul declare a value input, an amount input and a value output", () => {
	for (const component of [add, mul]) {
		assert.equal(component.inputs.value.collect, true);
		assert.equal(component.inputs.amount.kind, "number");
		assert.equal(component.outputs.value.kind, "number");
	}
});
