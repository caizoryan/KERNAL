import { test } from "node:test";
import assert from "node:assert/strict";
import * as chain from "../components/wg-chain.js";
import { markShapes } from "../core/mark-rings.js";

// A 100-wide bar: its hands are 100 apart.
const bar = "M0 0L100 0L100 20L0 20Z";
const base = { path: bar, size: 1, gap: 0, baseline: 0, offset: 0, max: 0, vary: 0, waves: 1, phase: 0, flip: "no", fill: "black", stroke: null, strokeWeight: 0 };
const lineMark = (points) => [{ type: "line", points }];
const run = (fields, points) => chain.transform({ ...base, ...fields, line: lineMark(points) });

test("people fill a straight line hand to hand and stop before running past its end", () => {
	const { marks, count } = run({}, [{ x: 0, y: 0 }, { x: 350, y: 0 }]);
	assert.equal(count, 3);
	assert.deepEqual(marks.map((m) => [m.x, m.y, m.rotation]), [[0, 0, 0], [100, 0, 0], [200, 0, 0]]);
	assert.deepEqual(marks[0].marks[0], { type: "path", d: bar, x: -0, y: -0, fill: "black", stroke: null, strokeWeight: 0 });
});

test("each person lies along their chord, so neighbours' hands meet on a bent line", () => {
	const { marks } = run({}, [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 300 }]);
	// The first chord leaves the corner 80 down: 60² + 80² = 100².
	assert.equal(marks[0].rotation, (Math.atan2(80, 60) * 180) / Math.PI);
	assert.deepEqual([marks[1].x, Math.round(marks[1].y)], [60, 80]);
	assert.equal(marks[1].rotation, 90);
	// Every person's right hand, with turns applied, lands on the next one's left.
	const shapes = markShapes(marks);
	for (let i = 0; i < shapes.length - 1; i++) {
		const [right] = shapes[i].rings[0].slice(1, 2);
		assert.ok(Math.hypot(right[0] - marks[i + 1].x, right[1] - marks[i + 1].y) < 1e-6);
	}
});

test("size, gap, offset and max set the spacing, start and how many", () => {
	const line = [{ x: 0, y: 0 }, { x: 1000, y: 0 }];
	assert.deepEqual(run({ size: 0.5, gap: 10 }, line).marks.slice(0, 3).map((m) => m.x), [0, 60, 120]);
	assert.equal(run({ size: 0.5 }, line).marks[0].scale, 0.5);
	assert.equal(run({ offset: 25 }, line).marks[0].x, 25);
	assert.equal(run({ max: 2 }, line).count, 2);
});

test("baseline sits a lower point of the person on the line, and flip stands them on its other side", () => {
	const { marks } = run({ baseline: 20, flip: "yes" }, [{ x: 0, y: 0 }, { x: 200, y: 0 }]);
	assert.equal(marks[0].marks[0].y, -20);
	assert.equal(marks[0].scaleY, -1);
});

test("a path line is followed too, and nothing is drawn without a line or a person", () => {
	const { count } = chain.transform({ ...base, line: [{ type: "path", d: "M0 0L125 0L250 0" }] });
	assert.equal(count, 2);
	assert.equal(chain.transform({ ...base, line: [] }).count, 0);
	assert.equal(run({ path: "" }, [{ x: 0, y: 0 }, { x: 500, y: 0 }]).count, 0);
});

test("with no path wired it chains the default wg-person", () => {
	assert.ok(chain.transform({ ...Object.fromEntries(Object.entries(chain.schema).map(([k, f]) => [k, f.default])), line: lineMark([{ x: 0, y: 0 }, { x: 600, y: 0 }]) }).count > 3);
});

test("vary makes the ends smaller than the middle, and hands still meet", () => {
	const { marks } = run({ vary: 0.8 }, [{ x: 0, y: 0 }, { x: 1000, y: 0 }]);
	const scales = marks.map((m) => m.scale);
	const biggest = scales.indexOf(Math.max(...scales));
	assert.ok(scales[0] < scales[biggest] && scales.at(-1) < scales[biggest]);
	assert.ok(biggest > 0 && biggest < scales.length - 1);
	// Each person's right hand (100 · scale along a straight line) lands on the next one's left.
	for (let i = 0; i < marks.length - 1; i++) assert.ok(Math.abs(marks[i].x + 100 * marks[i].scale - marks[i + 1].x) < 1e-6);
	// Negative vary inverts it; phase moves the peak.
	const inverted = run({ vary: -0.5 }, [{ x: 0, y: 0 }, { x: 1000, y: 0 }]).marks.map((m) => m.scale);
	assert.ok(inverted[0] > Math.min(...inverted));
	const shifted = run({ vary: 0.8, phase: 0.25 }, [{ x: 0, y: 0 }, { x: 1000, y: 0 }]).marks.map((m) => m.scale);
	assert.ok(shifted.indexOf(Math.max(...shifted)) < biggest);
});
