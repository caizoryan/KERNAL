import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as lensBlur from "../components/lens-blur/lens-blur.js";
import { irisScale } from "../components/lens-blur/iris.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test("a circular iris reaches the same distance in every direction", () => {
	for (const theta of [0, 1, 2.5, 4]) assert.equal(irisScale(theta, 0), 1);
});

test("a polygon's iris reaches its corners at the radius and dips at the middle of its sides", () => {
	close(irisScale(0, 4), 1);
	close(irisScale(Math.PI / 4, 4), Math.cos(Math.PI / 4));
	close(irisScale(Math.PI / 4 + (30 * Math.PI) / 180, 4, 0, 30), Math.cos(Math.PI / 4));
});

test("curvature bows a polygon's sides out to a circle", () => {
	close(irisScale(Math.PI / 4, 4, 1), 1);
	close(irisScale(Math.PI / 4, 4, 0.5), (1 + Math.cos(Math.PI / 4)) / 2);
});

test("a lens blur node passes Handles through and outputs no marks where there is no WebGL", () => {
	const document = { nodes: { b: { component: "lens-blur", data: {} } }, edges: {} };
	const { b } = evaluate(document, { "lens-blur": lensBlur });
	assert.deepEqual(b.outputs.marks, []);
	assert.equal(b.ownHandle, undefined, "it has no Handle of its own; those of the marks it receives pass through it (ADR 0028)");
});

import { originOf, blurAt } from "../components/lens-blur/iris.js";

test("the origin is the middle of the area until it is set", () => {
	assert.deepEqual(originOf({ width: 360, height: 720 }), { x: 180, y: 360 });
	assert.deepEqual(originOf({ originX: 10, originY: 20, width: 360, height: 720 }), { x: 10, y: 20 });
	assert.deepEqual(originOf({ originX: 0, originY: 0, width: 360, height: 720 }), { x: 0, y: 0 }, "zero is a place, not unset");
});

test("the blur is sharp at the origin and grows to the full radius at the focus distance", () => {
	assert.equal(blurAt(0, 100), 0);
	assert.equal(blurAt(50, 100), 0.5);
	assert.equal(blurAt(500, 100), 1);
	assert.equal(blurAt(0, 0), 1, "no focus distance blurs everything alike");
});

