import { test } from "node:test";
import assert from "node:assert/strict";
import * as ribbon from "../components/ribbon/ribbon.js";
import { layoutRibbon, meshFromRows, planPolyline, planStrip } from "../components/ribbon/ribbon-geometry.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test("marks repeat every tile along the flat ribbon, slid by the offset", () => {
	const marks = [{ type: "rect", x: 0, y: 0, width: 10, height: 10 }];
	assert.deepEqual(layoutRibbon(marks, { tile: 100, offset: 0, width: 20 }, 250).map((g) => g.x), [-100, 0, 100, 200]);
	assert.deepEqual(layoutRibbon(marks, { tile: 100, offset: 30, width: 20 }, 250).map((g) => g.x), [-70, 30, 130, 230]);
	assert.deepEqual(layoutRibbon(marks, { tile: 100, offset: -30, width: 20 }, 250).map((g) => g.x), [-30, 70, 170]);
	// Tile 0: one copy along the whole length, wrapping round.
	assert.deepEqual(layoutRibbon(marks, { tile: 0, offset: 50, width: 20 }, 250).map((g) => g.x), [-200, 50]);
	assert.deepEqual(layoutRibbon([], { tile: 100, width: 20 }, 250), []);
});

test("outside the browser the node outputs its flat sheet and length, but no scene", () => {
	const marks = [{ type: "rect", x: 0, y: 0, width: 10, height: 10 }];
	const data = Object.fromEntries(Object.entries(ribbon.schema).map(([key, field]) => [key, field.default]));
	const path = [[{ type: "path", d: "M0 0 L150 0 L300 0" }]];
	const outputs = ribbon.transform({ ...data, tile: 100, path, marks: [marks] }, data);
	assert.deepEqual(outputs.marks, []);
	close(outputs.length, 300);
	assert.equal(outputs.sheet.length, 4);
	assert.deepEqual(outputs.tile.marks, marks);
});

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a) => Math.hypot(a.x, a.y, a.z);

test("a plan is the first shape's points, closed shapes closed", () => {
	assert.deepEqual(planPolyline([{ type: "path", d: "M10 20 L300 20 L300 120", x: 5, y: 0 }]), [{ x: 15, y: 20 }, { x: 305, y: 20 }, { x: 305, y: 120 }]);
	const box = planPolyline([{ type: "rect", x: 0, y: 0, width: 10, height: 10 }]);
	assert.deepEqual(box.at(-1), box[0]);
	assert.deepEqual(planPolyline([{ type: "text", text: "hi" }]), []);
});

test("on a plan the ribbon stands upright, the plan's y running towards the viewer", () => {
	// The sketch: right along the back, round towards the viewer, back left, then right in front.
	const plan = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 220, y: 60 }, { x: 100, y: 80 }, { x: 120, y: 140 }, { x: 320, y: 140 }];
	const { rows, length } = planStrip(plan, { width: 50 });
	close(length, 200 + Math.hypot(20, 60) + Math.hypot(120, 20) + Math.hypot(20, 60) + 200);
	for (const [i, { edges }] of rows.entries()) {
		const [bottom, top] = edges;
		// Upright, 50 tall about y = 0, standing on the plan point (centred on the plan's middle).
		close(top.y - bottom.y, 50);
		close(top.y + bottom.y, 0);
		close(top.x, bottom.x);
		close(top.z, bottom.z);
		close(top.x, plan[i].x - 160);
		close(top.z, plan[i].y - 70);
	}
	// Later in the plan is lower on the page: nearer the camera.
	assert.ok(rows.at(-1).edges[0].z > rows[0].edges[0].z);
});

test("a plan running left to right shows its printed side to the front, and its back coming back", () => {
	const plan = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 50 }, { x: 0, y: 50 }];
	const mesh = meshFromRows(planStrip(plan, { width: 40 }).rows, 1);
	const corner = (k) => ({ x: mesh.position[3 * k], y: mesh.position[3 * k + 1], z: mesh.position[3 * k + 2] });
	const normalZ = (t) => {
		const [a, b, c] = mesh.index.slice(3 * t, 3 * t + 3).map(corner);
		const [u, v] = [sub(b, a), sub(c, a)];
		return u.x * v.y - u.y * v.x;
	};
	assert.ok(normalZ(0) > 0, "the first leg faces the camera");
	assert.ok(normalZ(4) < 0, "the leg coming back faces away");
});

test("twist leans a plan's ribbon about its length, keeping its width", () => {
	const { rows } = planStrip([{ x: 0, y: 0 }, { x: 100, y: 0 }], { width: 40, twist: 90 });
	const [bottom, top] = rows.at(-1).edges;
	close(len(sub(top, bottom)), 40);
	close(top.y, 0, 1e-9);
	assert.ok(top.z > 0, "leaned towards the front");
});

test("a mesh knows how far it reaches, for the camera", () => {
	const mesh = meshFromRows(planStrip([{ x: 0, y: 0 }, { x: 300, y: 400 }], { width: 60 }).rows, 500);
	close(mesh.radius, Math.hypot(150, 200, 30));
	assert.equal(mesh.position.length / 3, mesh.uv.length / 2);
});

test("a plan ribbon's length is its own, and with no plan it is empty", () => {
	const data = Object.fromEntries(Object.entries(ribbon.schema).map(([key, field]) => [key, field.default]));
	const path = [[{ type: "path", d: "M0 0 L300 0 L300 100" }]];
	const outputs = ribbon.transform({ ...data, path, marks: [] }, data);
	close(outputs.length, 400);
	assert.equal(ribbon.transform({ ...data, path: [], marks: [] }, data).length, 0);
});

test("vary narrows the ribbon at its ends", () => {
	const across = ({ edges: [a, b] }) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
	// A straight two-point plan is cut into pieces so the swell shows along it.
	const plan = planStrip([{ x: 0, y: 0 }, { x: 300, y: 0 }], { width: 20, vary: 0.5 }).rows;
	assert.ok(plan.length > 3);
	close(across(plan[0]), 10, 1e-6);
	close(across(plan[Math.floor(plan.length / 2)]), 20, 1e-6);
	// No vary: the plan's own points only.
	assert.equal(planStrip([{ x: 0, y: 0 }, { x: 300, y: 0 }], { width: 20 }).rows.length, 2);
});
