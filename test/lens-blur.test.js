import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as lensBlur from "../components/lens-blur/lens-blur.js";
import { irisScale, irisDrag, irisPath } from "../components/lens-blur/iris.js";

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

test("dragging the iris dot sets the radius, and turns a polygon", () => {
	assert.deepEqual(irisDrag({ radius: 10, blades: 0, rotation: 0 }, 5, 99, []).radius > 10, true);
	assert.equal(irisDrag({ radius: 10, blades: 0, rotation: 0 }, 5, 0, []).rotation, undefined, "a circle does not rotate");
	const turned = irisDrag({ radius: 10, blades: 6, rotation: 0 }, 0, 10, []);
	close(turned.rotation, 45);
	close(turned.radius, Math.hypot(10, 10));
});

test("a wired radius or rotation is left alone when dragging the dot", () => {
	assert.deepEqual(irisDrag({ radius: 10, blades: 6, rotation: 0 }, 0, 10, ["radius", "rotation"]), {});
});

test("the iris outline closes its path", () => {
	assert.match(irisPath(10, 5, 0, 0), /^M.*Z$/);
});

test("a lens blur node outputs a handle and no marks where there is no WebGL", () => {
	const document = { nodes: { b: { component: "lens-blur", data: {} } }, edges: {} };
	const { b } = evaluate(document, { "lens-blur": lensBlur });
	assert.deepEqual(b.outputs.marks, []);
	assert.equal(typeof b.outputs.handle.mount, "function");
	assert.equal(b.outputs.handle.hit({ x: 10, y: 10 }), true);
	assert.equal(b.outputs.handle.hit({ x: 400, y: 10 }), false);
	assert.equal(b.outputs.handle.hit({ x: -1, y: 10 }), false);
});

import { originOf, originDrag, blurAt, focusDrag, focusDot, radiusDrag } from "../components/lens-blur/iris.js";

test("the origin is the middle of the area until it is set", () => {
	assert.deepEqual(originOf({ width: 360, height: 720 }), { x: 180, y: 360 });
	assert.deepEqual(originOf({ originX: 10, originY: 20, width: 360, height: 720 }), { x: 10, y: 20 });
	assert.deepEqual(originOf({ originX: 0, originY: 0, width: 360, height: 720 }), { x: 0, y: 0 }, "zero is a place, not unset");
});

test("dragging the iris moves the origin, leaving wired fields alone", () => {
	const values = { width: 100, height: 100 };
	assert.deepEqual(originDrag(values, 5, -5), { originX: 55, originY: 45 });
	assert.deepEqual(originDrag(values, 5, -5, ["originX"]), { originY: 45 });
});

test("the blur is sharp at the origin and grows to the full radius at the focus distance", () => {
	assert.equal(blurAt(0, 100), 0);
	assert.equal(blurAt(50, 100), 0.5);
	assert.equal(blurAt(500, 100), 1);
	assert.equal(blurAt(0, 0), 1, "no focus distance blurs everything alike");
});

test("the focus dot sits toward the middle of the area, held inside it", () => {
	const area = { width: 400, height: 400 };
	assert.deepEqual(focusDot({ ...area, focus: 50 }), { x: 200, y: 150 }, "from the middle it points up");
	assert.deepEqual(focusDot({ ...area, originX: 0, originY: 200, focus: 50 }), { x: 50, y: 200 }, "from the left edge it points in");
	assert.deepEqual(focusDot({ ...area, focus: 5000 }), { x: 200, y: 8 }, "a huge focus is held inside the area");
});

test("dragging the focus dot sets the focus to the pointer's distance from the origin", () => {
	const area = { width: 400, height: 400 };
	assert.deepEqual(focusDrag({ ...area, focus: 50 }, 0, -30), { focus: 80 });
	assert.deepEqual(focusDrag({ ...area, focus: 50 }, 0, 30), { focus: 20 });
	assert.deepEqual(focusDrag({ ...area, focus: 5000 }, 0, 0), { focus: 192 }, "a held dot is measured where it is");
	assert.deepEqual(focusDrag({ ...area, focus: 50 }, 0, -30, ["focus"]), {});
});

test("dragging the iris's edge sets the radius so the edge reaches the pointer", () => {
	const circle = { width: 400, height: 400, blades: 0, curvature: 0, rotation: 0 };
	assert.deepEqual(radiusDrag(circle, { x: 260, y: 200 }), { radius: 60 });
	assert.deepEqual(radiusDrag(circle, { x: 200, y: 100 }), { radius: 100 });
	assert.deepEqual(radiusDrag(circle, { x: 260, y: 200 }, ["radius"]), {});
	// A square reaches its corners at the radius and the middle of its sides at cos(45°) of it.
	const square = { ...circle, blades: 4 };
	close(radiusDrag(square, { x: 300, y: 200 }).radius, 100);
	close(radiusDrag(square, { x: 300, y: 300 }).radius, 200); // 141.4 out, where the edge is at 0.7071 of the radius
});
