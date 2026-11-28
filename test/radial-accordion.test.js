import { test } from "node:test";
import assert from "node:assert/strict";
import * as fan from "../components/radial-accordion/radial-accordion.js";
import { creaseDirections, foldForSpread, foldWedges, layoutFan, panelCount, sheetSize, spread } from "../components/radial-accordion/radial-accordion-geometry.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const DEG = Math.PI / 180;
const base = { radius: 300, inner: 40, sweep: 180, panels: 6, fold: 0 };
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

test("the flat sheet holds the fan, apex below its top by the radius", () => {
	assert.deepEqual(sheetSize(base), { width: 600, height: 300, apex: { x: 300, y: 300 } });
	const narrow = sheetSize({ ...base, sweep: 90 });
	close(narrow.width, 600 * Math.sin(45 * DEG));
	assert.equal(narrow.height, 300);
	assert.equal(sheetSize({ ...base, sweep: 360 }).height, 600);
});

test("no wedge is wider than 170°", () => {
	assert.equal(panelCount({ sweep: 360, panels: 1 }), 3);
	assert.equal(panelCount({ sweep: 180, panels: 8 }), 8);
});

test("flat, the fan opens to its sweep and lies in its plane", () => {
	close(spread(base), 180);
	for (const d of creaseDirections(base)) close(d.z, 0);
});

test("folded, every wedge keeps its angle and the fan closes round its apex", () => {
	for (const fold of [0.3, 0.7, 1])
		for (const stagger of [0, 0.5]) {
			const p = { ...base, fold, stagger, easing: "sine" };
			const dirs = creaseDirections(p);
			for (let i = 0; i < dirs.length - 1; i++) close(Math.acos(dot(dirs[i], dirs[i + 1])), 30 * DEG, 1e-7);
			assert.ok(spread(p) < 180);
		}
	// Alternate creases rise and sink.
	const dirs = creaseDirections({ ...base, fold: 0.5 });
	assert.ok(dirs[0].z > 0 && dirs[1].z < 0 && dirs[2].z > 0);
	// Closed, it is a stick: nearly no spread left.
	assert.ok(spread({ ...base, fold: 1 }) < 10);
});

test("foldForSpread inverts spread", () => {
	const p = { ...base, stagger: 0.4, easing: "ease-in-out" };
	for (const fold of [0, 0.2, 0.5, 0.9]) assert.ok(Math.abs(foldForSpread(p, spread({ ...p, fold })) - fold) < 1e-6);
});

test("each wedge's mesh lies at its radii from the apex, its uvs on the flat sheet", () => {
	const wedges = foldWedges({ ...base, fold: 0.6 });
	assert.equal(wedges.length, 6);
	const { apex } = wedges;
	for (const { mesh } of wedges) {
		for (let k = 0; k < mesh.positions.length; k += 3) {
			const r = Math.hypot(mesh.positions[k] - apex.x, mesh.positions[k + 1] - apex.y, mesh.positions[k + 2] - apex.z);
			assert.ok(Math.abs(r - 40) < 1e-6 || Math.abs(r - 300) < 1e-6);
		}
		for (const uv of mesh.uvs) assert.ok(uv >= -1e-9 && uv <= 1 + 1e-9);
		assert.equal(mesh.outline.length, mesh.positions.length);
	}
	// Flat, a uv maps back to the point it came from (the sheet's y runs down, space's up).
	const flat = foldWedges(base);
	const { mesh } = flat[2];
	for (let v = 0; v < mesh.uvs.length / 2; v++) {
		close(mesh.uvs[v * 2] * 600 - 300, mesh.positions[v * 3] - flat.apex.x, 1e-6);
		close(mesh.uvs[v * 2 + 1] * 300 - 0, mesh.positions[v * 3 + 1] - flat.apex.y, 1e-6);
	}
});

test("each wire's marks stand upright on their own wedge, repeating", () => {
	const a = { type: "circle", x: 1, y: 1, radius: 1 };
	const b = { type: "circle", x: 2, y: 2, radius: 1 };
	const laid = layoutFan([[a], [b]], { ...base, layout: "panels" });
	assert.equal(laid.length, 6);
	assert.deepEqual(laid.map((g) => g.marks[0].marks[0]), [a, b, a, b, a, b]);
	assert.deepEqual(laid.map((g) => g.rotation.toFixed(6)), [-75, -45, -15, 15, 45, 75].map((r) => r.toFixed(6)));
	for (const g of laid) assert.deepEqual([g.x, g.y], [300, 300]);
	assert.deepEqual(layoutFan([[a], [b]], { ...base, layout: "sheet" }), [a, b]);
});

test("the node outputs its layout, wedges and spread; no scene without a browser", () => {
	const out = fan.transform({}, { ...base, layout: "panels" }, { packets: [{ marks: [{ type: "rect", x: 0, y: 0, width: 5, height: 5 }] }] });
	assert.deepEqual(out.marks, []);
	assert.equal(out.sheet.length, 6);
	assert.equal(out.panels, 6);
	close(out.spread, 180);
	assert.equal(out.folded.length, 6);
	assert.ok(!Object.keys(out).includes("folded"));
});
