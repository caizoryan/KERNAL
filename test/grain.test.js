import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as grain from "../components/grain/grain.js";
import { sizeDot, sizeDrag } from "../components/grain/size.js";

test("a grain node outputs a handle and no marks where there is no WebGL", () => {
	const document = { nodes: { g: { component: "grain", data: {} } }, edges: {} };
	const { g } = evaluate(document, { grain });
	assert.deepEqual(g.outputs.marks, []);
	assert.equal(typeof g.outputs.handle.mount, "function");
	assert.equal(g.outputs.handle.hit({ x: 10, y: 10 }), true);
	assert.equal(g.outputs.handle.hit({ x: 400, y: 10 }), false);
});

test("the size dot sits right of the origin by a gap plus the size", () => {
	assert.deepEqual(sizeDot({ width: 100, height: 100, size: 5 }), { x: 75, y: 50 });
	assert.deepEqual(sizeDot({ originX: 0, originY: 10, width: 100, height: 100, size: 2 }), { x: 22, y: 10 });
});

test("dragging the size dot sideways sets the size, held above zero, leaving a wired size alone", () => {
	assert.deepEqual(sizeDrag({ size: 5 }, 3), { size: 8 });
	assert.deepEqual(sizeDrag({ size: 5 }, -50), { size: 0.1 });
	assert.deepEqual(sizeDrag({ size: 5 }, 3, ["size"]), {});
});
