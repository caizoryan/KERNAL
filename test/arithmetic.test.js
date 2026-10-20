import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as add from "../components/add/add.js";
import * as mul from "../components/mul/mul.js";
import * as divide from "../components/divide/divide.js";
import { id as numberId, schema, inputs, outputs, transform } from "../components/number/number.js";

const number = { id: numberId, schema, inputs, outputs, transform };
const result = (component, data, wired = []) => {
	const nodes = { n: { component, data }, ...Object.fromEntries(wired.map((value, i) => [`s${i}`, { component: "number", data: { value } }])) };
	const edges = Object.fromEntries(wired.map((_, i) => [`e${i}`, { from: { node: `s${i}`, output: "value" }, to: { node: "n", input: "value" } }]));
	return evaluate({ nodes, edges, variables: {}, functions: {} }, { add, mul, divide, number }).n;
};
const run = (...args) => result(...args).outputs;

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

test("divide outputs the first wired value divided by the rest, then by its amount, and the amount alone with nothing wired", () => {
	assert.deepEqual(run("divide", { amount: 2 }, [12, 3]), { value: 2 });
	assert.deepEqual(run("divide", { amount: 4 }, [10]), { value: 2.5 });
	assert.deepEqual(run("divide", {}, [7]), { value: 7 });
	assert.deepEqual(run("divide", { amount: 3 }), { value: 3 });
});

test("divide errors on a zero divisor instead of passing Infinity on", () => {
	assert.equal(result("divide", { amount: 0 }, [5]).error, "division by zero");
	assert.equal(result("divide", { amount: 2 }, [5, 0]).error, "division by zero");
	assert.deepEqual(run("divide", { amount: 2 }, [0]), { value: 0 });
});

test("add, mul and divide declare a value input, an amount input and a value output", () => {
	for (const component of [add, mul, divide]) {
		assert.equal(component.inputs.value.collect, true);
		assert.equal(component.inputs.amount.kind, "number");
		assert.equal(component.outputs.value.kind, "number");
	}
});
