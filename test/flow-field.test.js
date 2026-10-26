import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as flowField from "../components/flow-field/flow-field.js";
import * as swirl from "../components/swirl/swirl.js";

const run = (component, data) =>
	evaluate({ nodes: { field: { component: component.id, data } }, edges: {}, variables: {}, functions: {} }, { [component.id]: component }).field.outputs;

test("a flow field draws the swirl flow mode's lines over its background", () => {
	const data = { width: 120, height: 80, spacing: 30, colour: "#fedcba", background: "#123456", time: 1.5 };
	const flowMarks = run(flowField, data).marks;
	const swirlMarks = run(swirl, { ...data, mode: "flow", content: "lines" }).marks;

	assert.deepEqual(flowMarks, swirlMarks);
	assert.deepEqual(flowMarks[0], { type: "rect", x: 0, y: 0, width: 120, height: 80, fill: "#123456", stroke: null });
	assert.ok(flowMarks.slice(1).every((mark) => mark.type === "line" && mark.stroke === "#fedcba"));
	assert.equal("marks" in flowField.inputs, false);
});

test("a flow field can taper every line toward both ends", () => {
	const marks = run(flowField, {
		width: 60,
		height: 60,
		spacing: 34,
		length: 20,
		stroke: 4,
		difference: 0,
		angle: 0,
		strength: 0,
		taper: 100,
		background: null,
	}).marks;

	assert.deepEqual(marks, [
		{
			type: "polygon",
			points: [
				{ x: 20, y: 30 },
				{ x: 30, y: 28 },
				{ x: 40, y: 30 },
				{ x: 40, y: 30 },
				{ x: 30, y: 32 },
				{ x: 20, y: 30 },
			],
			fill: "white",
			stroke: null,
		},
	]);
});
