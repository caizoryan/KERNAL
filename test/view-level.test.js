import test from "node:test";
import assert from "node:assert/strict";
import { FULL, LEVELS, gridLayout, gridOrigin, levelFlags } from "../core/view-level.js";

test("the full level hides nothing, and each step down keeps what the steps above hid", () => {
	assert.equal(FULL, LEVELS.length - 1);
	assert.ok(Object.values(levelFlags(FULL)).every((flag) => flag === false));
	assert.ok(Object.values(levelFlags(0)).every((flag) => flag === true));
	for (let level = 1; level <= FULL; level++) {
		const below = levelFlags(level - 1);
		for (const [flag, on] of Object.entries(levelFlags(level))) if (on) assert.ok(below[flag], `${flag} stays on below ${LEVELS[level]}`);
	}
	assert.deepEqual(
		Object.entries(levelFlags(4)).filter(([, on]) => on).map(([flag]) => flag),
		["dimEdges", "noPortNames", "noEdges"]
	);
});

test("a grid is near square, rows as tall and columns as wide as their largest node, from the origin", () => {
	const sizes = { a: { width: 100, height: 50 }, b: { width: 200, height: 80 }, c: { width: 120, height: 30 }, d: { width: 50, height: 60 }, e: { width: 10, height: 10 } };
	const slots = gridLayout(["a", "b", "c", "d", "e"], sizes, { x: 1000, y: 500 }, 10);
	// 5 nodes → 3 columns: a b c / d e. Column widths 100, 200, 120; row heights 80, 60.
	assert.deepEqual(slots, {
		a: { x: 1000, y: 500 },
		b: { x: 1110, y: 500 },
		c: { x: 1320, y: 500 },
		d: { x: 1000, y: 590 },
		e: { x: 1110, y: 590 },
	});
	assert.deepEqual(gridLayout([], sizes), {});
	assert.deepEqual(gridLayout(["x"], {}), { x: { x: 0, y: 0 } }, "an unmeasured node takes no room");
});

test("the grid starts at the top-left of the nodes' saved positions", () => {
	assert.deepEqual(gridOrigin([{ x: 300, y: -20 }, { x: -50, y: 400 }]), { x: -50, y: -20 });
	assert.deepEqual(gridOrigin([]), { x: 0, y: 0 });
});
