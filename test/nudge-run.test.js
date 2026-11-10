import { test } from "node:test";
import assert from "node:assert/strict";
import { nudgeRun } from "../core/nudge-run.js";
import { moveXY } from "../core/handles.js";

test("nudgeRun previews each press and commits once on quiet or early scope change", () => {
	let next = 0; const timers = new Map(), edits = [];
	const make = () => nudgeRun({ participants: [{ node: "a", handle: { move: moveXY }, origin: { x: 2, y: 3 } }], edit: (fields, preview) => edits.push({ fields, preview }), setTimer: (fn) => { timers.set(++next, fn); return next; }, clearTimer: (id) => timers.delete(id) });
	const run = make();
	run.press("ArrowRight", false); run.press("ArrowDown", true);
	assert.equal(timers.size, 1);
	[...timers.values()][0]();
	assert.deepEqual(edits, [
		{ fields: { a: { x: 3, y: 3 } }, preview: true },
		{ fields: { a: { x: 3, y: 13 } }, preview: true },
		{ fields: { a: { x: 3, y: 13 } }, preview: false },
	]);
	const nextRun = make(); nextRun.press("ArrowLeft", false); nextRun.commit(); nextRun.commit();
	assert.equal(edits.filter((edit) => !edit.preview).length, 2);
	assert.equal(timers.size, 0);
});
