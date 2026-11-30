import { test } from "node:test";
import assert from "node:assert/strict";
import * as dust from "../components/dust.js";
import * as union from "../components/union.js";

const rect = (x, y, width, height) => ({ type: "rect", x, y, width, height });
const data = (extra = {}) => ({ ...Object.fromEntries(Object.entries(dust.schema).map(([k, v]) => [k, v.default])), width: 100, height: 100, ...extra });
const run = (area, extra = {}, wired = {}) => dust.transform({ area, ...wired }, data(extra));

test("dots fall only inside the area, as small circles in the fill", () => {
	const { marks, count } = run([rect(0, 0, 50, 100)], { count: 400 });
	assert.ok(count > 120 && count < 280, `about half of 400: ${count}`);
	for (const m of marks) {
		assert.equal(m.type, "circle");
		assert.ok(m.x >= 0 && m.x <= 50, `x ${m.x}`);
		assert.equal(m.fill, "#ffffff");
		assert.ok(m.radius > 0 && m.radius <= 0.8 * 1.5 + 1e-9);
	}
	assert.equal(run([], { count: 400 }).count, 0, "no area, no dust");
});

test("progress lets the dots in by turn, and the dots already in stay put", () => {
	const area = [rect(0, 0, 100, 100)];
	const half = run(area, { count: 300, progress: 0.5, fade: 0 });
	const all = run(area, { count: 300, progress: 1, fade: 0 });
	assert.ok(Math.abs(half.count - 150) <= 1);
	assert.equal(all.count, 300);
	assert.deepEqual(half.marks.map(({ x, y }) => [x, y]), all.marks.slice(0, half.count).map(({ x, y }) => [x, y]));
	const fading = run(area, { count: 300, progress: 0.5, fade: 0.1, opacityJitter: 0 });
	assert.ok(fading.marks.at(-1).opacity < fading.marks[0].opacity, "the newest dot is still fading in");
});

test("a growing area gains dots where it grows without the others moving", () => {
	const small = run([rect(0, 0, 50, 100)], { count: 300 });
	const big = run([rect(0, 0, 100, 100)], { count: 300 });
	const key = ({ x, y }) => `${x},${y}`;
	const inBig = new Set(big.marks.map(key));
	assert.ok(small.marks.every((m) => inBig.has(key(m))));
	assert.ok(big.count > small.count);
});

test("a hole in a padded union outline stays clear of dust", () => {
	const ring = [rect(0, 0, 100, 20), rect(0, 80, 100, 20), rect(0, 0, 20, 100), rect(80, 0, 20, 100)];
	const outline = union.transform({ marks: [ring], precision: 1, padding: 2 }, { paddingJoin: "miter" }).marks;
	const { marks } = run(outline, { count: 2000, x: -10, y: -10, width: 120, height: 120 });
	assert.ok(marks.length > 500);
	assert.ok(marks.every(({ x, y }) => !(x > 22.01 && x < 77.99 && y > 22.01 && y < 77.99)), "nothing inside the hole");
});
