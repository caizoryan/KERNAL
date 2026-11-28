import test from "node:test";
import assert from "node:assert/strict";
import { DEAD_ZONE, RING_RADIUS, click, hover, move, open, release, start, wedgeAt } from "../core/radial-gesture.js";

const flick = (point) => release(move(start({ count: 8 }), point));

test("a flick straight up, right and down picks wedges 0, 2 and 4", () => {
	assert.deepEqual(flick({ x: 0, y: -80 }), { outcome: "run", path: [0], shift: false });
	assert.equal(flick({ x: 80, y: 0 }).path[0], 2);
	assert.equal(flick({ x: 0, y: 80 }).path[0], 4);
	assert.equal(flick({ x: -80, y: 0 }).path[0], 6);
});

test("wedges are 45 degrees wide, centred on the compass points", () => {
	assert.equal(wedgeAt(8, { x: 20, y: -60 }), 0);
	assert.equal(wedgeAt(8, { x: 60, y: -60 }), 1);
	assert.equal(wedgeAt(8, { x: -1, y: -80 }), 0);
	assert.equal(wedgeAt(8, { x: -60, y: -60 }), 7);
});

test("inside the dead zone nothing is highlighted", () => {
	assert.equal(wedgeAt(8, { x: 0, y: -(DEAD_ZONE - 1) }), null);
});

test("moving back into the dead zone un-highlights", () => {
	const out = move(start({ count: 8 }), { x: 80, y: 0 });
	assert.deepEqual(release(move(out, { x: 2, y: 2 })), { outcome: "cancel" }, "having left once, it is a cancel, not click mode");
});

test("shift at release is reported", () => {
	assert.equal(release(move(start({ count: 8 }), { x: 0, y: -80 }), { shift: true }).shift, true);
});

// Wedge 1 (NE) of the first Ring is a Ring of 4; everything else is a Command.
const childCount = (path) => (path.length === 1 && path[0] === 1 ? 4 : null);
const begin = () => start({ count: 8, childCount });
const NE = { x: RING_RADIUS * 0.75, y: -RING_RADIUS * 0.75 }; // just past the outer edge, in wedge 1
const FLICK_E = { x: NE.x + 60, y: NE.y }; // from the crossing point, due east: wedge 2 of the nested Ring

test("crossing a Ring wedge's outer edge opens it at the crossing point; a flick inside runs a Command", () => {
	let state = move(begin(), { x: 50, y: -50 });
	assert.equal(state.rings.length, 1, "inside the edge it is only highlighted");
	state = move(state, NE);
	assert.equal(state.rings.length, 2);
	assert.deepEqual(state.rings[1].centre, NE);
	assert.equal(state.rings[1].count, 4);
	assert.deepEqual(release(move(state, FLICK_E)), { outcome: "run", path: [1, 1], shift: false });
});

test("moving back into the parent's dead zone closes the nested Ring", () => {
	const open = move(begin(), NE);
	const back = move(open, { x: 5, y: -5 });
	assert.equal(back.rings.length, 1);
	assert.deepEqual(release(back), { outcome: "cancel" });
	assert.deepEqual(release(move(back, { x: 0, y: -80 })), { outcome: "run", path: [0], shift: false });
});

test("releasing on a Ring wedge that was not opened cancels", () => {
	assert.deepEqual(release(move(begin(), { x: 50, y: -50 })), { outcome: "cancel" });
});

test("releasing in a nested Ring's dead zone cancels", () => {
	assert.deepEqual(release(move(begin(), NE)), { outcome: "cancel" });
});

test("release without leaving the dead zone gives click mode", () => {
	assert.deepEqual(release(start({ count: 8 })), { outcome: "click-mode" });
	assert.deepEqual(release(move(start({ count: 8 }), { x: 3, y: -4 })), { outcome: "click-mode" });
});

test("release after moving into a wedge still runs, with shift carried", () => {
	assert.deepEqual(release(move(start({ count: 8 }), { x: 80, y: 0 }), { shift: true }), { outcome: "run", path: [2], shift: true });
});

test("click mode: hover highlights, a click on a Command runs it with shift, outside or the dead zone closes", () => {
	const state = start({ count: 8, childCount });
	assert.equal(hover(state, { x: 0, y: -80 }).rings[0].wedge, 0);
	assert.equal(hover(hover(state, { x: 0, y: -80 }), { x: 2, y: 2 }).rings[0].wedge, null);
	assert.equal(hover(state, { x: 0, y: -(RING_RADIUS + 10) }).rings[0].wedge, null);
	assert.deepEqual(click(state, { x: 0, y: -80 }, { shift: true }), { outcome: "run", path: [0], shift: true });
	assert.deepEqual(click(state, { x: 0, y: -(RING_RADIUS + 10) }), { outcome: "close" });
	assert.deepEqual(click(state, { x: 2, y: 2 }), { outcome: "close" });
});

test("clicking a Ring wedge opens its Ring at that wedge; picking inside it gives the nested path", () => {
	const result = click(begin(), { x: 50, y: -50 });
	assert.equal(result.outcome, "open");
	const { rings } = result.state;
	assert.equal(rings.length, 2);
	assert.equal(rings[0].wedge, 1);
	assert.equal(rings[1].count, 4);
	assert.deepEqual(rings[1].centre, open(begin(), 1).rings[1].centre);
	const at = (x, y) => ({ x: rings[1].centre.x + x, y: rings[1].centre.y + y });
	assert.deepEqual(click(result.state, at(80, 0)), { outcome: "run", path: [1, 1], shift: false });
	assert.deepEqual(click(result.state, at(0, 0)), { outcome: "close" });
});
