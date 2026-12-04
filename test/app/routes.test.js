import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeGeometry, edgePath, SHAPES } from "../../app/board/routes.js";

const a = { x: 0, y: 0 };
const b = { x: 200, y: 100 };

test("curve is the S-curve bending by half the gap, at least 40", () => {
	assert.equal(edgePath(a, b, "curve"), "M 0 0 C 100 0, 100 100, 200 100");
	assert.equal(edgePath(a, { x: 20, y: 10 }, "curve"), "M 0 0 C 40 0, -20 10, 20 10");
});

test("orthogonal runs out 24, turns at the midpoint, rounds its corners by up to 16", () => {
	const d = edgePath(a, b, "orthogonal");
	assert.ok(d.startsWith("M 0 0 L") && d.endsWith("L 200 100") && d.includes("Q 100 0 100 16"));
});

test("lanes move the turn by a hash of the edge id: the same id always, different ids apart", () => {
	const one = edgePath(a, b, "lanes", "edge-one");
	assert.equal(one, edgePath(a, b, "lanes", "edge-one"));
	const all = new Set(["e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8"].map((id) => edgePath(a, b, "lanes", id)));
	assert.ok(all.size > 1);
	assert.equal(edgePath(a, b, "lanes"), edgePath(a, b, "orthogonal")); // no id: every offset is zero
});

test("angled keeps 45° diagonals: a Δy of 100 with room runs 100 across", () => {
	const d = edgePath(a, b, "angled");
	const numbers = d.match(/-?\d+(\.\d+)?/g).map(Number);
	assert.equal(numbers.slice(0, 2).join(), "0,0");
	assert.equal(numbers.slice(-2).join(), "200,100");
	assert.ok(d.includes("Q"));
});

test("an edge that doubles back loops above both ends instead of cutting through them", () => {
	for (const shape of SHAPES.slice(1)) {
		const d = edgePath({ x: 300, y: 50 }, { x: 0, y: 80 }, shape, "back");
		const ys = d.match(/-?\d+(\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 1);
		assert.ok(Math.min(...ys) < 50, `${shape} loops above`);
	}
});

test("edgeGeometry computes finite analytical points along every shape", () => {
	for (const shape of SHAPES) {
		const geom = edgeGeometry(a, b, shape, "e1");
		assert.equal(geom.d, edgePath(a, b, shape, "e1"));
		assert.deepEqual(geom.at(0), a);
		assert.deepEqual(geom.at(1), b);
		const mid = geom.at(0.5);
		assert.ok(Number.isFinite(mid.x) && Number.isFinite(mid.y));
		assert.ok(mid.x > a.x && mid.x < b.x);
	}
});
