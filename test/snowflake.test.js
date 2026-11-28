import { test } from "node:test";
import assert from "node:assert/strict";
import * as snowflake from "../components/snowflake/snowflake.js";
import { difference, union } from "../core/polygon-ops.js";

const base = { arms: 6, radius: 100, x: 0, y: 0, rotation: 0, cutX: 0, cutY: 0, cutScale: 1, precision: 1, fill: "black", stroke: null, strokeWeight: 1 };
const make = (cut, data = {}, inputs = {}) => snowflake.transform({ ...base, cut, ...inputs }, { mode: "cut", mirror: "yes", edge: "arc", ...data });

// Signed area of a ring and of a multipolygon (holes wind opposite, so they subtract).
const ringArea = (ring) => ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * y; }, 0) / 2;
const area = (geometry) => Math.abs(geometry.flat().reduce((sum, ring) => sum + ringArea(ring), 0));
const holes = (geometry) => geometry.reduce((sum, polygon) => sum + polygon.length - 1, 0);

test("uncut paper unfolds into the whole disc (or hexagon), in one piece", () => {
	const { folded, marks } = make([]);
	assert.equal(folded.flake.length, 1);
	assert.equal(holes(folded.flake), 0);
	assert.ok(Math.abs(area(folded.flake) - Math.PI * 100 * 100) < 30);
	assert.equal(marks.length, 1);
	assert.equal(marks[0].type, "path");
	const hexagon = make([], { edge: "straight" }).folded.flake;
	assert.ok(Math.abs(area(hexagon) - 2 * Math.sqrt(3) * 100 * 100) < 1, "a hexagon 100 from its middle to each side");
});

test("the wedge is 180 / arms degrees, right of the spine", () => {
	const { paper } = make([], { edge: "straight" }, { arms: 6 }).folded;
	assert.deepEqual(paper[1].map(Math.round), [0, -100]);
	assert.ok(Math.abs(paper[2][0] - 100 * Math.tan(Math.PI / 6)) < 1e-9 && paper[2][1] === -100);
	const arc = make([], {}, { arms: 6 }).folded.paper;
	assert.ok(Math.abs(Math.atan2(arc.at(-1)[0], -arc.at(-1)[1]) - Math.PI / 6) < 1e-9);
	assert.ok(paper.every(([x]) => x >= 0));
});

test("a cut on the spine becomes one hole per arm; off the spine, two (mirrored)", () => {
	const onSpine = make([{ type: "circle", x: 0, y: -50, radius: 8 }]).folded.flake;
	assert.equal(onSpine.length, 1);
	assert.equal(holes(onSpine), 6);
	const offSpine = make([{ type: "rect", x: 10, y: -80, width: 10, height: 6 }]).folded.flake;
	assert.equal(holes(offSpine), 12);
	assert.ok(Math.abs(area(offSpine) - (Math.PI * 10000 - 12 * 60)) < 30);
});

test("mirror 'no' turns the wedge 2 × arms times without reflecting it", () => {
	const flake = make([{ type: "rect", x: 10, y: -80, width: 10, height: 6 }], { mirror: "no" }).folded.flake;
	assert.equal(holes(flake), 12);
	// Mirrored, the two holes of an arm stand symmetric about its spine; turned, they do not.
	const centres = (geometry) => geometry[0].slice(1).map((ring) => {
		const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
		return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
	});
	const mirrored = centres(make([{ type: "rect", x: 10, y: -80, width: 10, height: 6 }]).folded.flake);
	const symmetric = (points) => points.every(([x, y]) => points.some(([u, v]) => Math.abs(u + x) < 0.5 && Math.abs(v - y) < 0.5));
	assert.ok(symmetric(mirrored));
	assert.ok(!symmetric(centres(flake)));
});

test("mode 'keep' keeps only the paper inside the shapes", () => {
	const flake = make([{ type: "rect", x: 0, y: -60, width: 10, height: 20 }], { mode: "keep" }).folded.flake;
	// Each arm keeps a 20 × 20 square straddling the spine.
	assert.equal(flake.length, 6);
	assert.ok(Math.abs(area(flake) - 6 * 400) < 1);
});

test("cutX, cutY and cutScale place the cut on the wedge", () => {
	const there = make([{ type: "circle", x: 500, y: 450, radius: 4 }], {}, { cutX: 500, cutY: 500, cutScale: 2 }).folded;
	const ring = there.cut[0];
	const cx = ring.reduce((s, [x]) => s + x, 0) / ring.length, cy = ring.reduce((s, [, y]) => s + y, 0) / ring.length;
	assert.ok(Math.abs(cx) < 0.5 && Math.abs(cy + 100) < 0.5, "the circle's centre lands 100 up the spine");
	assert.equal(holes(there.flake), 0, "past the paper's edge it notches the rim, no hole");
});

test("the snowflake stands at (x, y), turned by rotation; wedge is the cut paper there", () => {
	const { marks, wedge, handle } = make([], { edge: "straight" }, { x: 200, y: 300, rotation: 90 });
	const points = [...marks[0].d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [+x, +y]);
	const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
	assert.ok(Math.abs(Math.max(...xs) - 300) < 0.01, "the up arm, turned 90°, points right");
	assert.ok(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - 300) < 0.01);
	assert.equal(wedge.length, 1);
	assert.ok(handle.hit({ x: 200, y: 300 }) && !handle.hit({ x: 0, y: 0 }));
});

test("cutting along the wedge's edges merges cleanly between copies (no seams, no throw)", () => {
	const cut = [{ type: "path", d: "M0 -95L20 -85L0 -70Z" }, { type: "polygon", points: [{ x: 49.9, y: -86.5 }, { x: 30, y: -60 }, { x: 60, y: -40 }] }];
	for (const arms of [3, 5, 6, 8, 12]) {
		const { flake } = make(cut, {}, { arms }).folded;
		assert.equal(flake.length, 1, `${arms} arms`);
	}
});

test("robust difference and union in polygon-ops", () => {
	const square = (x, y, s) => [[[x, y], [x + s, y], [x + s, y + s], [x, y + s]]];
	assert.ok(Math.abs(area(difference([square(0, 0, 10)], [square(2, 2, 2)])) - 96) < 1e-9);
	assert.deepEqual(difference([[[[0, 0], [1, 0], [2, 0]]]], [square(0, 0, 1)]), []);
	assert.ok(Math.abs(area(union([square(0, 0, 10)], [square(5, 0, 10)])) - 150) < 1e-9);
});

test("shadow 'yes' adds the crease shading: one side of every fold, half the snowflake", () => {
	const cut = [{ type: "rect", x: 0, y: -90, width: 20, height: 80 }];
	const plain = make(cut, { mode: "keep" });
	assert.equal(plain.marks.length, 1, "no shadow by default");
	const { marks, folded } = make(cut, { mode: "keep", shadow: "yes" }, { shadowColour: "#ff000040" });
	assert.equal(marks.length, 2);
	assert.deepEqual({ fill: marks[1].fill, stroke: marks[1].stroke }, { fill: "#ff000040", stroke: null });
	assert.equal(folded.shade.length, 6, "one facet per arm");
	assert.ok(Math.abs(area(folded.shade) - area(folded.flake) / 2) < 1, "mirrored: the shaded facets are exactly half");
	// Each facet lies clockwise of its arm's spine: one of them right of the up arm.
	assert.ok(folded.shade.some((polygon) => polygon[0].every(([x, y]) => x >= -1e-6 && y <= 1e-6)));
});

test("open animates the unfolding: 0 is the folded wedge, 1 the snowflake", () => {
	const cut = [{ type: "rect", x: 10, y: -80, width: 10, height: 6 }];
	const folded = make(cut, {}, { open: 0 }).folded;
	assert.equal(folded.flake.length, 1);
	assert.ok(Math.abs(area(folded.flake) - area(folded.piece)) < 1, "every layer stacked on the wedge");
	const full = make(cut).folded.flake;
	assert.ok(Math.abs(area(make(cut, {}, { open: 1 }).folded.flake) - area(full)) < 1 && holes(make(cut, {}, { open: 1 }).folded.flake) === holes(full));
	// Half open, the fan has swung out both ways from the wedge: copies stand left and right of the spine.
	const halfway = make(cut, {}, { open: 0.5 }).folded.flake.flat(2);
	assert.ok(halfway.some(([x]) => x < -50) && halfway.some(([x]) => x > 50));
	const areas = [0, 0.25, 0.5, 0.75, 1].map((open) => area(make(cut, {}, { open }).folded.flake));
	assert.ok(areas.every((a, i) => i === 0 || a >= areas[i - 1] - 1), "the fan only grows as it opens");
	assert.ok(make(cut, { mirror: "no" }, { open: 0.5 }).folded.flake.length >= 1);
});

test("unfold 'repeat' shows the copies in place, one after another clockwise", () => {
	const cut = [{ type: "rect", x: 10, y: -80, width: 10, height: 6 }];
	const at = (open) => make(cut, { unfold: "repeat" }, { open }).folded;
	const wedge = at(0);
	assert.ok(Math.abs(area(wedge.flake) - area(wedge.piece)) < 1, "the wedge alone at 0");
	assert.ok(Math.abs(area(at(1).flake) - area(make(cut).folded.flake)) < 1, "the whole snowflake at 1");
	// 12 half-wedges: at 1/11 two show, the wedge and its clockwise neighbour (the next arm's mirrored half).
	const two = at(1 / 11).flake;
	assert.ok(Math.abs(area(two) - 2 * area(wedge.piece)) < 1);
	assert.ok(two.flat(2).every(([x]) => x >= -1e-6), "both right of the spine");
	const areas = Array.from({ length: 12 }, (_, k) => area(at(k / 11).flake));
	assert.ok(areas.every((a, k) => k === 0 || a > areas[k - 1]), "one more copy each step");
});
