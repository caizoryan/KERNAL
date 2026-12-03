// Tests for the 4 ported Core components: item, horizontal-line, vertical-line, and fold-typer.
import "../../scripts/core-imports.js";
import test from "node:test";
import assert from "node:assert/strict";

const [item, hLine, vLine, foldTyper] = await Promise.all([
	import("../../components/core/item/item.js"),
	import("../../components/core/horizontal-line/horizontal-line.js"),
	import("../../components/core/vertical-line/vertical-line.js"),
	import("../../components/core/fold-typer/fold-typer.js"),
]);

test("core/item indexes with negative offsets and wrapping", () => {
	assert.deepEqual(item.transform({ list: ["a", "b", "c"], index: -1 }, { wrap: "no" }), { value: "c", count: 3 });
	assert.deepEqual(item.transform({ list: ["a", "b", "c"], index: 4 }, { wrap: "yes" }), { value: "b", count: 3 });
	assert.deepEqual(item.transform({ list: ["a", "b", "c"], index: 4 }, { wrap: "no" }), { value: undefined, count: 3 });
});

test("core/horizontal-line and core/vertical-line emit line or tapered polygon marks", () => {
	const h = hLine.transform({ x: 10, y: 20, length: 50, taper: 0, stroke: "black", strokeWeight: 4 });
	assert.equal(h.marks[0].type, "line");
	assert.deepEqual(h.marks[0].points, [{ x: 10, y: 20 }, { x: 60, y: 20 }]);
	const tapered = hLine.transform({ x: 0, y: 0, length: 100, taper: 100, stroke: "red", strokeWeight: 10 });
	assert.equal(tapered.marks[0].type, "polygon");
	assert.equal(tapered.marks[0].points.length, 6);
	const v = vLine.transform({ x: 5, y: 10, length: 40, stroke: "blue", strokeWeight: 2 });
	assert.deepEqual(v.marks[0].points, [{ x: 5, y: 10 }, { x: 5, y: 50 }]);
});

test("core/fold-typer lays out letters from core/fold outputs", () => {
	const a = { letter: "A", width: 40, height: 80, lines: [[20, 20]], rotate: 0 };
	const out = foldTyper.transform({ letter: [a], string: "A A", x: 10, y: 15, tracking: 5, scale: 1, stroke: "black", fill: "white", strokeWeight: 2, bounding: 0 });
	assert.ok(out.marks.length >= 2);
	assert.ok(out.bounds.width > 40 && out.bounds.height > 0);
});
