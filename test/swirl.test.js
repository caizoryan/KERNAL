import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import { renderSVG } from "../app/renderers/svg.js";
import * as swirl from "../components/swirl/swirl.js";
import * as circle from "../components/circle/circle.js";
import { camera, cells, field2D, field3D, orbit, originAt, originPoint } from "../components/swirl/field.js";

const close = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-9, `${message ?? ""} ${a} ≈ ${b}`);
const defaults = Object.fromEntries(Object.entries(swirl.schema).map(([key, field]) => [key, field.default]));
const run = (data = {}, extra = {}) => evaluate({ nodes: { s: { component: "swirl", data }, ...extra.nodes }, edges: extra.edges ?? {} }, { swirl, circle }).s;

test("cells sit on the spacing grid, centred in the area, 18 points clear of its edges", () => {
	const grid = cells({ width: 500, height: 300, spacing: 34, mode: "ripple" });
	assert.equal(grid.length, 13 * 7);
	close(grid[0].x, (500 - 12 * 34) / 2);
	close(grid.at(-1).x, 500 - grid[0].x);
	assert.ok(grid.every(({ z }) => z === 0));
});

test("3D with depth stacks layers from -depth/2 to depth/2; without depth there is one", () => {
	const flat = cells({ width: 100, height: 100, spacing: 34, mode: "swirl3d", depth: 0, layers: 5 });
	const deep = cells({ width: 100, height: 100, spacing: 34, mode: "swirl3d", depth: 200, layers: 5 });
	assert.equal(deep.length, flat.length * 5);
	assert.deepEqual([...new Set(deep.map(({ z }) => z))], [-100, -50, 0, 50, 100]);
});

test("the swirl turns glyphs across the line to the origin, by the wave", () => {
	const values = { ...defaults, mode: "swirl", strength: 0, angle: 0, width: 100, height: 100, originX: 0.5, originY: 0.5 };
	close(field2D({ x: 100, y: 50 }, values, 0).rotation, Math.PI / 2, "to the right of the origin, a glyph points down");
	const { weight } = field2D({ x: 50, y: 50 }, values, Math.PI / 2);
	close(weight, values.stroke, "a trough of the wave is thinnest");
});

test("the 3D swirl's middle plane is the 2D swirl", () => {
	const values = { ...defaults, mode: "swirl", width: 400, height: 300 };
	for (const cell of [{ x: 30, y: 40 }, { x: 310, y: 220 }]) {
		const flat = field2D(cell, values, 0.7);
		const deep = field3D({ x: cell.x - 200, y: cell.y - 150, z: 0 }, values, 0.7);
		close(Math.atan2(deep.u.y, deep.u.x), Math.atan2(Math.sin(flat.rotation), Math.cos(flat.rotation)));
		close(deep.weight, flat.weight);
	}
});

test("a camera looking straight on projects the middle plane to itself, and unprojects back", () => {
	const view = camera({ width: 400, height: 300, depth: 0, cameraYaw: 0, cameraPitch: 0, cameraDistance: 900 });
	const p = view.project({ x: 20, y: -30, z: 0 });
	close(p.x, 220);
	close(p.y, 120);
	const turned = camera({ width: 400, height: 300, depth: 240, cameraYaw: 30, cameraPitch: 20, cameraDistance: 900 });
	const seen = turned.project({ x: 50, y: 60, z: 0 });
	const back = turned.unprojectPlane(seen.x, seen.y);
	close(back.x, 50);
	close(back.y, 60);
});

test("dragging the origin puts it under the pointer, in 2D and on the middle plane in 3D", () => {
	const flat = { ...defaults, width: 200, height: 100 };
	assert.deepEqual(originAt(flat, 50, 25), { originX: 0.25, originY: 0.25 });
	assert.deepEqual(originAt(flat, -10, 500), { originX: 0, originY: 1 }, "clamped to the area");
	const deep = { ...defaults, mode: "swirl3d", width: 400, height: 300, originX: 0.3, originY: 0.6 };
	const { x, y } = originPoint(deep);
	const at = originAt(deep, x, y);
	close(at.originX, 0.3);
	close(at.originY, 0.6);
});

test("orbiting turns 0.35° per pixel and stays within the camera's limits", () => {
	assert.deepEqual(orbit({ cameraYaw: 0, cameraPitch: 0 }, 100, 100), { cameraYaw: 35, cameraPitch: -35 });
	assert.deepEqual(orbit({ cameraYaw: 170, cameraPitch: -70 }, 100, 100), { cameraYaw: 175, cameraPitch: -75 });
});

test("a swirl draws its background, then one round-capped line per cell, `length` long", () => {
	const { outputs } = run({ width: 200, height: 200 });
	const [backdrop, ...lines] = outputs.marks;
	assert.deepEqual(backdrop, { type: "rect", x: 0, y: 0, width: 200, height: 200, fill: "black", stroke: null });
	assert.equal(lines.length, cells({ ...defaults, width: 200, height: 200 }).length);
	for (const { type, points, lineCap } of lines) {
		assert.equal(type, "line");
		assert.equal(lineCap, "round");
		close(Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y), 22);
	}
	assert.equal(outputs.handle.hit({ x: 10, y: 10 }), true);
	assert.equal(outputs.handle.hit({ x: 210, y: 10 }), false);
});

test("the wave moves with time", () => {
	const still = run({ width: 100, height: 100, time: 0 }).outputs.marks;
	const later = run({ width: 100, height: 100, time: 1 }).outputs.marks;
	assert.notDeepEqual(still, later);
});

test("words cycle through the cells, centred on them", () => {
	const marks = run({ width: 140, height: 60, content: "words", text: "ONE two", background: null }).outputs.marks;
	assert.deepEqual(marks.map((group) => group.marks[0].text), ["ONE", "two", "ONE"]);
	assert.equal(marks[0].marks[0].align, "center");
});

test("the shape is the six-sided bar, `length` tall, stretched by shapeWidth", () => {
	const [, shape] = run({ width: 60, height: 60, content: "shape", strength: 0, angle: 0, length: 100, shapeWidth: 50 }).outputs.marks;
	assert.equal(shape.type, "polygon");
	assert.equal(shape.points.length, 6);
	const xs = shape.points.map(({ x }) => x);
	const ys = shape.points.map(({ y }) => y);
	close(Math.max(...xs) - Math.min(...xs), (92.9861 - 0.000624639) / 2, "half as wide");
	close(Math.max(...ys) - Math.min(...ys), 99.6474 + 0.00100528, "length tall, in its 100-point box");
});

test("wired marks are stamped in each cell instead, turned about their (0, 0)", () => {
	const { outputs } = run(
		{ width: 60, height: 60, shapeWidth: 200, background: null },
		{ nodes: { c: { component: "circle", data: { x: 0, y: 0, radius: 3 } } }, edges: { e: { from: { node: "c", output: "marks" }, to: { node: "s", input: "marks" } } } }
	);
	const [stamp] = outputs.marks;
	assert.equal(stamp.type, "group");
	assert.equal(stamp.scaleX, 2);
	assert.equal(stamp.marks[0].type, "circle");
});

test("in 3D every glyph is in view by default, drawn back to front, and renders", () => {
	for (const content of ["lines", "words", "shape"]) {
		const { outputs } = run({ mode: "swirl3d", content, width: 200, height: 200 });
		const count = cells({ ...defaults, mode: "swirl3d", width: 200, height: 200 }).length;
		assert.equal(outputs.marks.length, count + 1, content);
		assert.doesNotMatch(renderSVG(outputs.marks, { width: 200, height: 200 }), /NaN|undefined|Infinity/);
	}
});

test("spacingDiff 0 leaves the grid even", () => {
	const even = cells({ width: 300, height: 200, spacing: 30, mode: "ripple" });
	assert.deepEqual(cells({ width: 300, height: 200, spacing: 30, mode: "ripple", spacingDiff: 0, originX: 0.2, originY: 0.7 }), even);
});

test("spacingDiff above 0 spaces glyphs wider the farther they are from the spacing origin; below 0, nearer it", () => {
	// One row through the middle, spreading from the middle: gaps between neighbours, from the origin out.
	const row = (spacingDiff) => {
		const grid = cells({ width: 400, height: 40, spacing: 20, mode: "ripple", spacingDiff, originX: 0.5, originY: 0.5 });
		const right = grid.filter(({ x }) => x > 200).map(({ x }) => x);
		return right.slice(1).map((x, i) => x - right[i]);
	};
	const growing = row(1);
	const shrinking = row(-1);
	assert.ok(growing.every((gap, i) => i === 0 || gap > growing[i - 1]), `gaps grow outward: ${growing}`);
	assert.ok(shrinking.every((gap, i) => i === 0 || gap < shrinking[i - 1]), `gaps shrink outward: ${shrinking}`);
	assert.ok(growing.every((gap) => gap > 0) && shrinking.every((gap) => gap > 0), "no glyph passes another");
});

test("the spacing spreads from its own origin when set, else from the wave's", () => {
	const at = (extra) => cells({ width: 200, height: 200, spacing: 40, mode: "ripple", spacingDiff: 1, originX: 0.5, originY: 0.5, ...extra });
	const fromWave = at({});
	assert.deepEqual(at({ spacingOriginX: null, spacingOriginY: null }), fromWave, "unset falls back to the wave's origin");
	const fromCorner = at({ spacingOriginX: 0, spacingOriginY: 0 });
	assert.notDeepEqual(fromCorner, fromWave);
	// Spreading from the top-left corner, every glyph moves along its line from that corner.
	const even = cells({ width: 200, height: 200, spacing: 40, mode: "ripple" });
	fromCorner.forEach(({ x, y }, i) => close(Math.atan2(y, x), Math.atan2(even[i].y, even[i].x)));
});

test("spread glyphs stay inside the area and keep filling it, whichever way and from wherever", () => {
	const even = cells({ width: 300, height: 200, spacing: 20, mode: "ripple" });
	const extent = (grid, axis) => [Math.min(...grid.map((cell) => cell[axis])), Math.max(...grid.map((cell) => cell[axis]))];
	for (const spacingDiff of [-2, -1, 1, 2])
		for (const [originX, originY] of [[0.5, 0.5], [0.2, 0.8], [0, 0], [1, 0.5]]) {
			const grid = cells({ width: 300, height: 200, spacing: 20, mode: "ripple", spacingDiff, originX, originY });
			assert.ok(grid.every(({ x, y }) => x >= -1e-9 && x <= 300 + 1e-9 && y >= -1e-9 && y <= 200 + 1e-9), `inside at ${spacingDiff} from ${originX}, ${originY}`);
		}
	// The grid's edges stay put, so the glyphs span exactly what the even grid does rather than
	// gathering at the origin or spilling past it.
	for (const spacingDiff of [-1, 1]) {
		const spread = cells({ width: 300, height: 200, spacing: 20, mode: "ripple", spacingDiff, originX: 0.57, originY: 0.52 });
		for (const axis of ["x", "y"]) {
			const [[lo, hi], [evenLo, evenHi]] = [extent(spread, axis), extent(even, axis)];
			close(lo, evenLo);
			close(hi, evenHi);
		}
	}
});

test("a swirl node lays its glyphs out with spacingDiff, wired or not", () => {
	const lines = (data) => run({ mode: "ripple", width: 200, height: 200, spacing: 40, background: null, ...data }).outputs.marks.map(({ points }) => points?.[0]);
	assert.notDeepEqual(lines({ spacingDiff: 1 }), lines({}));
	assert.deepEqual(lines({ spacingDiff: 0 }), lines({}));
});
