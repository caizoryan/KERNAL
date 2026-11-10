import test from "node:test";
import assert from "node:assert/strict";
import { canvasSurface } from "../components/frame/canvas-surface.js";

// A fake DOM surface and canvas factory that count creations, and a hand-run Clock queue.
function rig() {
	let created = 0;
	const queue = [];
	const painted = [];
	let redraws = [];
	let dpr = 1;
	const surface = {
		childNodes: [],
		get firstChild() {
			return this.childNodes[0] ?? null;
		},
		replaceChildren(...nodes) {
			this.childNodes = nodes;
		},
	};
	const surfaceOf = canvasSurface({
		create: () => ({ id: ++created, style: {} }),
		render: (canvas, marks, { width, height, scale, redraw }) => {
			painted.push({ canvas, marks, width, height, scale });
			redraws.push(redraw);
		},
		schedule: (fn) => queue.push(fn),
		scale: () => dpr,
	});
	const flush = () => queue.splice(0).forEach((fn) => fn());
	return { surface, surfaceOf, painted, queue, flush, get created() { return created; }, redraws: () => redraws, setDpr: (v) => (dpr = v) };
}

test("repeated draws keep one canvas per Display, in the surface", () => {
	const r = rig();
	for (let i = 0; i < 5; i++) r.surfaceOf.draw(r.surface, [i], { width: 100 + i, height: 50 });
	assert.equal(r.created, 1);
	assert.equal(r.surface.childNodes.length, 1);
	assert.equal(r.surface.firstChild, r.surfaceOf.canvas);
	assert.equal(r.surfaceOf.canvas.style.width, "104px");
});

test("separate Displays own separate canvases", () => {
	const a = rig();
	const b = rig();
	a.surfaceOf.draw(a.surface, [], { width: 1, height: 1 });
	b.surfaceOf.draw(b.surface, [], { width: 1, height: 1 });
	assert.notEqual(a.surfaceOf.canvas, b.surfaceOf.canvas);
});

test("size and device pixel ratio are read at each draw", () => {
	const r = rig();
	r.surfaceOf.draw(r.surface, [], { width: 10, height: 20 });
	r.setDpr(2);
	r.surfaceOf.draw(r.surface, [], { width: 30, height: 40 });
	assert.deepEqual(r.painted.map((p) => [p.width, p.height, p.scale]), [[10, 20, 1], [30, 40, 2]]);
});

test("a late image arrival redraws the marks it was drawn with, once, if still current", () => {
	const r = rig();
	r.surfaceOf.draw(r.surface, ["a"], { width: 1, height: 1 });
	r.redraws()[0]();
	r.flush();
	assert.equal(r.painted.length, 2);
	assert.deepEqual(r.painted[1].marks, ["a"]);
});

test("an image arrival for superseded marks never repaints them", () => {
	const r = rig();
	r.surfaceOf.draw(r.surface, ["old"], { width: 1, height: 1 });
	const stale = r.redraws()[0];
	r.surfaceOf.draw(r.surface, ["new"], { width: 1, height: 1 });
	stale();
	r.flush();
	assert.equal(r.painted.length, 2);
	assert.ok(r.painted.every((p, i) => i === 0 || p.marks[0] === "new"));
});

test("a callback already queued on the Clock is void once the marks change", () => {
	const r = rig();
	r.surfaceOf.draw(r.surface, ["old"], { width: 1, height: 1 });
	r.redraws()[0]();
	r.surfaceOf.draw(r.surface, ["new"], { width: 1, height: 1 });
	r.flush();
	assert.equal(r.painted.length, 2);
});

test("canvas to svg to canvas: release voids callbacks and the same canvas returns", () => {
	const r = rig();
	r.surfaceOf.draw(r.surface, ["c1"], { width: 1, height: 1 });
	const first = r.surfaceOf.canvas;
	const stale = r.redraws()[0];
	r.surfaceOf.release();
	r.surface.replaceChildren({ svg: true });
	stale();
	r.flush();
	assert.equal(r.painted.length, 1);
	assert.deepEqual(r.surface.firstChild, { svg: true });
	r.surfaceOf.draw(r.surface, ["c2"], { width: 1, height: 1 });
	assert.equal(r.surfaceOf.canvas, first);
	assert.equal(r.created, 1);
	assert.equal(r.surface.firstChild, first);
});

test("nothing paints after dispose, queued or late", () => {
	const r = rig();
	r.surfaceOf.draw(r.surface, ["a"], { width: 1, height: 1 });
	r.redraws()[0]();
	r.surfaceOf.dispose();
	r.flush();
	r.redraws()[0]();
	r.flush();
	r.surfaceOf.draw(r.surface, ["b"], { width: 1, height: 1 });
	assert.equal(r.painted.length, 1);
});
