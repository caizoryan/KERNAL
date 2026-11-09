import test from "node:test";
import assert from "node:assert/strict";
import * as circle from "../components/circle/circle.js";
import * as rect from "../components/rect/rect.js";
import * as path from "../components/path/path.js";
import * as line from "../components/line/line.js";
import * as bubble from "../components/speech-bubble/speech-bubble.js";

// `move` is pure (ADR 0012): no mount, no DOM.
const handleOf = (component, inputs, data = {}) => component.transform(inputs, data).handle;

const boxes = {
	rect: handleOf(rect, { x: 10, y: 20, width: 100, height: 60 }),
	"speech-bubble": handleOf(bubble, { x: 10, y: 20, width: 100, height: 60 }, { direction: "south" }),
};
const origin = { x: 10, y: 20, width: 100, height: 60 };

for (const [name, handle] of Object.entries(boxes)) {
	test(`${name} Handle moves x and y, leaving wired fields out`, () => {
		assert.deepEqual(handle.move(origin, 5, -5, []), { x: 15, y: 15 });
		assert.deepEqual(handle.move(origin, 5, -5, ["x"]), { y: 15 });
		assert.deepEqual(handle.move(origin, 5, -5, ["y", "width"]), { x: 15 });
		assert.deepEqual(handle.move(origin, 5, -5, ["x", "y"]), {});
	});
}

test("circle Handle moves its centre", () => {
	const handle = handleOf(circle, { x: 100, y: 100, radius: 50 });
	const o = { x: 100, y: 100, radius: 50 };
	assert.deepEqual(handle.move(o, 3, 4, []), { x: 103, y: 104 });
	assert.deepEqual(handle.move(o, 3, 4, ["y"]), { x: 103 });
	assert.deepEqual(handle.move(o, 3, 4, ["x", "y"]), {});
});

test("path Handle moves x and y; point editing is the mounted box's concern", () => {
	const handle = handleOf(path, { d: "M0 0L10 10", x: 5, y: 6 });
	const o = { d: "M0 0L10 10", x: 5, y: 6 };
	assert.deepEqual(handle.move(o, 1, 2, []), { x: 6, y: 8 });
	assert.deepEqual(handle.move(o, 1, 2, ["x"]), { y: 8 });
	assert.deepEqual(handle.move(o, 1, 2, ["x", "y"]), {});
});

test("line Handle moves both endpoints, but not a line drawn through fed points", () => {
	const o = { x1: 0, y1: 0, x2: 10, y2: 20 };
	const handle = handleOf(line, o, {});
	assert.deepEqual(handle.move(o, 1, 2, []), { x1: 1, y1: 2, x2: 11, y2: 22 });
	assert.deepEqual(handle.move(o, 1, 2, ["x2"]), { x1: 1, y1: 2, y2: 22 });
	assert.deepEqual(handle.move(o, 1, 2, ["x1", "y1", "x2", "y2"]), {});
	assert.deepEqual(handle.move({ ...o, points: [{ x: 0, y: 0 }] }, 1, 2, []), {});
});

// ---- group move combine helper and the operations it becomes
import { groupMoveFields, lockAxis, operationsFor } from "../core/handles.js";

const part = (node, handle, origin, wired = []) => ({ node, handle, origin, wired });
const at = (x, y) => ({ x, y, width: 10, height: 10 });

test("groupMoveFields moves every participant by the same offset", () => {
	const out = groupMoveFields([part("a", boxes.rect, at(0, 0)), part("b", boxes.rect, at(50, 60))], 5, 7);
	assert.deepEqual(out, { a: { x: 5, y: 7 }, b: { x: 55, y: 67 } });
});

test("groupMoveFields axis lock keeps the dominant axis", () => {
	const ps = [part("a", boxes.rect, at(0, 0))];
	assert.deepEqual(groupMoveFields(ps, 5, -9, { axisLock: true }), { a: { x: 0, y: -9 } });
	assert.deepEqual(groupMoveFields(ps, -9, 5, { axisLock: true }), { a: { x: -9, y: 0 } });
	assert.deepEqual(lockAxis(3, 3), [3, 0]);
});

test("groupMoveFields leaves wired fields, skips Handles without move, drops empties", () => {
	const noMove = { hit: () => true };
	const out = groupMoveFields([part("a", boxes.rect, at(0, 0), ["x"]), part("b", noMove, at(0, 0)), part("c", boxes.rect, at(0, 0), ["x", "y"])], 4, 4);
	assert.deepEqual(out, { a: { y: 4 } });
	assert.deepEqual(groupMoveFields([part("c", boxes.rect, at(0, 0), ["x", "y"]), part("b", noMove, at(0, 0))], 4, 4), {});
	assert.deepEqual(groupMoveFields([], 4, 4), {});
});

test("operationsFor sets existing data fields, inserts others, and decides once", () => {
	const doc = { nodes: { a: { data: { x: 1 } }, b: { data: {} } } };
	const types = {};
	assert.deepEqual(operationsFor(doc, { a: { x: 2, y: 3 }, b: { x: 4 } }, types), [
		{ type: "set", path: ["nodes", "a", "data", "x"], value: 2 },
		{ type: "insert", path: ["nodes", "a", "data", "y"], value: 3 },
		{ type: "insert", path: ["nodes", "b", "data", "x"], value: 4 },
	]);
	const after = { nodes: { a: { data: { x: 2, y: 3 } }, b: { data: { x: 4 } } } };
	assert.equal(operationsFor(after, { a: { y: 9 } }, types)[0].type, "insert");
});

// ---- nudge (spec: group-move, ticket 03)
import { nudgeParticipants, nudgeStep } from "../core/handles.js";

test("nudgeStep: 1 point per arrow, 10 with shift, null for other keys", () => {
	assert.deepEqual(nudgeStep("ArrowLeft"), [-1, 0]);
	assert.deepEqual(nudgeStep("ArrowRight"), [1, 0]);
	assert.deepEqual(nudgeStep("ArrowUp"), [0, -1]);
	assert.deepEqual(nudgeStep("ArrowDown", true), [0, 10]);
	assert.equal(nudgeStep("a"), null);
});

const frameResult = (...handles) => ({ outputs: Object.defineProperty({}, "handles", { value: handles }) });
const movable = boxes.rect;
const fixed = { move: undefined };
const nodeResults = (extra = {}) => ({
	a: { inputs: { x: 1, y: 2 }, wired: ["y"] },
	b: { inputs: { x: 5, y: 6 }, wired: [] },
	c: { inputs: { x: 9, y: 9 }, wired: [] },
	d: { inputs: {}, wired: [] },
	...extra,
});

test("nudgeParticipants: selected movable nodes from every Frame, each once, with origin and wired", () => {
	const results = nodeResults({
		f1: frameResult({ node: "a", handle: movable }, { node: "b", handle: movable }, { node: "c", handle: movable }, { node: "d", handle: fixed }),
		f2: frameResult({ node: "b", handle: movable }),
		plain: { outputs: {} },
	});
	const got = nudgeParticipants(results, ["a", "b", "d"]);
	assert.deepEqual(got.map((p) => p.node), ["a", "b"]);
	assert.deepEqual(got[0].origin, { x: 1, y: 2 });
	assert.deepEqual(got[0].wired, ["y"]);
	assert.deepEqual(groupMoveFields(got, 3, 4), { a: { x: 4 }, b: { x: 8, y: 10 } });
	assert.deepEqual(nudgeParticipants(results, []), []);
	assert.deepEqual(nudgeParticipants({}, ["a"]), []);
});
