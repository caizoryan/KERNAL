// Nested Handles (ADR 0027, 0028): Handles travel with marks; a group (a level) carries those that
// reach it, placed through its transform; clicks pick the outermost group, double-clicks enter one
// level, Esc steps out. Effects pass them straight through.
import test from "node:test";
import assert from "node:assert/strict";
import * as circle from "../components/circle/circle.js";
import * as rect from "../components/rect/rect.js";
import * as group from "../components/group.js";
import * as frame from "../components/frame/frame.js";
import * as recolour from "../components/recolour/recolour.js";
import * as repeat from "../components/repeat.js";
import * as shader from "../components/shader/shader.js";
import { evaluate } from "../core/evaluate.js";
import {
	applyMatrix, enterAt, enteredKeys, framePlacements, groupMatrix, groupMoveFields, invert, markBounds, matrixScale, multiply, nudgeParticipants, parentSelection, pickAt, placementHit, placementInputs,
} from "../core/handles.js";

const components = { circle, rect, group, frame, recolour, repeat, shader };
let n = 0;
const edge = (from, output, to, input) => [`e${n++}`, { from: { node: from, output }, to: { node: to, input } }];
// Wires a node's marks into another node; its Handles travel with them.
const nest = (from, to) => [edge(from, "marks", to, "marks")];

const close = (actual, expected) => {
	for (const key of Object.keys(expected)) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-9, `${key}: ${actual[key]} ≠ ${expected[key]}`);
};

// A circle (centre 10, 10, radius 10) and a rect (40, 0, 10 × 10) inside group g, which is turned
// 90° about (0, 0) and moved to (100, 0); a rect r straight in the Frame at (0, 50).
// In the Frame the circle covers x 80–100, y 0–20, the inner rect x 50–60, y 0–10, and the
// group's box x 50–100, y 0–20.
const document = () => ({
	nodes: {
		c: { component: "circle", data: { x: 10, y: 10, radius: 10 } },
		s: { component: "rect", data: { x: 0, y: 40, width: 10, height: 10 } },
		g: { component: "group", data: { x: 100, y: 0, rotation: 90 } },
		r: { component: "rect", data: { x: 0, y: 50, width: 20, height: 20 } },
		f: { component: "frame", data: {} },
	},
	edges: Object.fromEntries([...nest("c", "g"), ...nest("s", "g"), ...nest("g", "f"), ...nest("r", "f")]),
});

test("a group carries the Handles travelling with its marks, placed through its transform", () => {
	const results = evaluate(document(), components);
	const placements = framePlacements(results.f);
	assert.deepEqual(placements.map(({ key }) => key), ["g", "g/c", "g/s", "r"]);
	assert.deepEqual(placements.map(({ parentNode }) => parentNode), [null, "g", "g", null]);
	const c = placements.find(({ key }) => key === "g/c");
	close(applyMatrix(c.matrix, { x: 10, y: 10 }), { x: 90, y: 10 });
	assert.equal(placementHit(c, { x: 90, y: 10 }), true);
	assert.equal(placementHit(c, { x: 10, y: 10 }), false, "hit in the Frame's points, not the circle's");
	assert.deepEqual(results.g.outputs.marks[0].marks.length, 2, "the group's marks are unchanged");
});

test("a click selects the outermost group; inside one, its siblings; outside it, the top", () => {
	const placements = framePlacements(evaluate(document(), components).f);
	assert.equal(pickAt(placements, [], { x: 90, y: 10 }).key, "g");
	assert.equal(pickAt(placements, [], { x: 10, y: 60 }).key, "r");
	assert.equal(pickAt(placements, [], { x: 500, y: 500 }), null);
	// With the circle selected, the group is entered.
	assert.deepEqual(enteredKeys(placements, ["c"]), ["g"]);
	assert.equal(pickAt(placements, ["c"], { x: 55, y: 5 }).key, "g/s", "a sibling in the group");
	assert.equal(pickAt(placements, ["c"], { x: 10, y: 60 }).key, "r", "outside the group, the top level");
	assert.equal(pickAt(placements, ["c"], { x: 75, y: 15 }).key, "g", "the group's empty space picks the group");
});

test("a double-click on a selected group enters it; on anything else it does nothing", () => {
	const placements = framePlacements(evaluate(document(), components).f);
	assert.equal(enterAt(placements, ["g"], { x: 90, y: 10 }).key, "g/c");
	assert.equal(enterAt(placements, ["g"], { x: 55, y: 5 }).key, "g/s");
	assert.equal(enterAt(placements, ["g"], { x: 75, y: 15 }), null, "no child under the pointer");
	assert.equal(enterAt(placements, [], { x: 90, y: 10 }), null, "the group isn't selected");
	assert.equal(enterAt(placements, ["c"], { x: 90, y: 10 }), null, "a circle has nothing to enter");
});

test("each double-click enters one level of nested groups, and Esc steps back out", () => {
	const doc = {
		nodes: {
			c: { component: "circle", data: { x: 10, y: 10, radius: 10 } },
			inner: { component: "group", data: { x: 5, y: 0 } },
			outer: { component: "group", data: { x: 0, y: 5, scale: 2 } },
			f: { component: "frame", data: {} },
		},
		edges: Object.fromEntries([...nest("c", "inner"), ...nest("inner", "outer"), ...nest("outer", "f")]),
	};
	const results = evaluate(doc, components);
	const placements = framePlacements(results.f);
	assert.deepEqual(placements.map(({ key }) => key), ["outer", "outer/inner", "outer/inner/c"]);
	// The circle's centre: (10, 10) → inner (15, 10) → outer (30, 25).
	const at = { x: 30, y: 25 };
	close(applyMatrix(placements[2].matrix, { x: 10, y: 10 }), at);
	assert.equal(matrixScale(placements[2].matrix), 2);

	let selection = [pickAt(placements, [], at).node];
	assert.deepEqual(selection, ["outer"]);
	selection = [enterAt(placements, selection, at).node];
	assert.deepEqual(selection, ["inner"]);
	selection = [enterAt(placements, selection, at).node];
	assert.deepEqual(selection, ["c"]);
	assert.deepEqual(enteredKeys(placements, selection), ["outer/inner", "outer"], "deepest first");
	assert.equal(pickAt(placements, selection, at).key, "outer/inner/c", "a click inside keeps the level");

	selection = parentSelection(results, selection);
	assert.deepEqual(selection, ["inner"]);
	selection = parentSelection(results, selection);
	assert.deepEqual(selection, ["outer"]);
	assert.deepEqual(parentSelection(results, selection), [], "Esc at the top clears");
});

test("a nested node follows the pointer: a drag is carried into its own points", () => {
	const results = evaluate(document(), components);
	const c = framePlacements(results.f).find(({ key }) => key === "g/c");
	const participants = [{ node: "c", handle: c.handle, matrix: c.matrix, origin: results.c.inputs, wired: [] }];
	// The group is turned 90°: right across the Frame is up in the circle's points.
	close(groupMoveFields(participants, 10, 0).c, { x: 10, y: 0 });
	close(groupMoveFields(participants, 0, 10).c, { x: 20, y: 10 });
	// ⇧ locks to the Frame's axes before the offset is carried in.
	close(groupMoveFields(participants, 10, 3, { axisLock: true }).c, { x: 10, y: 0 });
});

test("a nudge moves a nested node the way the arrow points on screen", () => {
	const results = evaluate(document(), components);
	const [participant] = nudgeParticipants(results, ["c"]);
	assert.equal(participant.node, "c");
	close(groupMoveFields([participant], 1, 0).c, { x: 10, y: 9 });
});

test("a Handle reaching the Frame by two paths is placed at each; a nudge takes the first", () => {
	const doc = document();
	Object.assign(doc.edges, Object.fromEntries([edge("c", "marks", "f", "marks")]));
	const results = evaluate(doc, components);
	const keys = framePlacements(results.f).filter(({ node }) => node === "c").map(({ key }) => key);
	assert.deepEqual(keys, ["g/c", "c"]);
	assert.equal(nudgeParticipants(results, ["c"]).length, 1);
	assert.deepEqual(parentSelection(results, ["c"]), ["g"], "Esc from a node that is also at the top still steps out");
});

test("a group's matrix matches how its bounds and renderers carry its children", () => {
	const mark = { type: "group", x: 7, y: -3, rotation: 30, scale: 1.5, scaleX: 2, originX: 4, originY: 9, matrix: [1, 0, 0.5, 1, 2, 3], marks: [{ type: "rect", x: 0, y: 0, width: 10, height: 10 }] };
	const m = groupMatrix(mark);
	const corners = [[0, 0], [10, 0], [10, 10], [0, 10]].map(([x, y]) => applyMatrix(m, { x, y }));
	const box = markBounds(mark);
	close(box, { left: Math.min(...corners.map((p) => p.x)), top: Math.min(...corners.map((p) => p.y)) });
	close(applyMatrix(multiply(invert(m), m), { x: 3, y: 4 }), { x: 3, y: 4 });
});

test("an empty group still passes on nothing and keeps its own Handle", () => {
	const results = evaluate({ nodes: { g: { component: "group", data: {} }, f: { component: "frame", data: {} } }, edges: Object.fromEntries(nest("g", "f")) }, components);
	assert.deepEqual(results.g.handles.marks[0].handle.children, []);
	assert.equal(results.g.ownHandle.bounds, null);
	assert.equal("handle" in results.g.outputs, false, "its own Handle is no port");
	assert.deepEqual(framePlacements(results.f).map(({ key }) => key), ["g"]);
});

test("a Frame passes its Handles on like a group: picked whole, entered, and stepped out of", () => {
	// Circle c in group g in Frame inner, which is wired into Frame outer.
	const doc = {
		nodes: {
			c: { component: "circle", data: { x: 10, y: 10, radius: 10 } },
			g: { component: "group", data: { x: 5, y: 0 } },
			inner: { component: "frame", data: { width: 100, height: 80 } },
			outer: { component: "frame", data: {} },
		},
		edges: Object.fromEntries([...nest("c", "g"), ...nest("g", "inner"), ...nest("inner", "outer")]),
	};
	const results = evaluate(doc, components);
	assert.deepEqual(framePlacements(results.inner).map(({ key }) => key), ["g", "g/c"], "the inner Frame still edits its own Handles");
	const placements = framePlacements(results.outer);
	assert.deepEqual(placements.map(({ key }) => key), ["inner", "inner/g", "inner/g/c"]);
	assert.deepEqual(results.inner.ownHandle.bounds, { left: 0, top: 0, right: 100, bottom: 80 });
	// A Frame's marks leave unmoved, so the circle sits where the group puts it.
	const at = { x: 15, y: 10 };
	close(applyMatrix(placements[2].matrix, { x: 10, y: 10 }), at);

	let selection = [pickAt(placements, [], at).node];
	assert.deepEqual(selection, ["inner"]);
	assert.equal(pickAt(placements, [], { x: 90, y: 70 }).node, "inner", "anywhere on its page");
	assert.equal(pickAt(placements, [], { x: 150, y: 150 }), null);
	selection = [enterAt(placements, selection, at).node];
	assert.deepEqual(selection, ["g"]);
	selection = [enterAt(placements, selection, at).node];
	assert.deepEqual(selection, ["c"]);
	// c is at the top of nothing: inside g in both Frames.
	assert.deepEqual(parentSelection(results, ["c"]), ["g"]);
	// g is at the top of the inner Frame but inside the outer one, so Esc steps out to it.
	assert.deepEqual(parentSelection(results, ["g"]), ["inner"]);
	assert.deepEqual(nudgeParticipants(results, ["c"]).length, 1, "a node in both Frames is nudged once");
});

test("a Frame's own Handle resizes its page from the east and south, never moves, and keeps it at least 1", () => {
	const handle = evaluate({ nodes: { f: { component: "frame", data: { width: 100, height: 80 } } }, edges: {} }, components).f.ownHandle;
	assert.equal(handle.move, undefined, "a Frame takes no part in a group move");
	assert.equal(handle.frame, true);
	const origin = { width: 100, height: 80 };
	assert.deepEqual(frame.pageResized(origin, "se", 10, 20, []), { width: 110, height: 100 });
	assert.deepEqual(frame.pageResized(origin, "w", 10, 0, []), {}, "the west side holds still");
	assert.deepEqual(frame.pageResized(origin, "e", -500, 0, []), { width: 1 });
	assert.deepEqual(frame.pageResized(origin, "se", 10, 20, ["width"]), { height: 100 });
});

test("an effect passes Handles straight through: no level of its own, so a click reaches the circle", () => {
	// Circle c → recolour → repeat → Frame: neither is a level.
	const doc = {
		nodes: {
			c: { component: "circle", data: { x: 10, y: 10, radius: 10 } },
			tint: { component: "recolour", data: {} },
			copies: { component: "repeat", data: { count: 3, stepX: 50 } },
			f: { component: "frame", data: {} },
		},
		edges: Object.fromEntries([...nest("c", "tint"), ...nest("tint", "copies"), ...nest("copies", "f")]),
	};
	const results = evaluate(doc, components);
	assert.deepEqual(results.tint.handles.marks.map(({ node }) => node), ["c"], "the recolour passes the circle's Handle on as it is");
	const placements = framePlacements(results.f);
	assert.deepEqual(placements.map(({ key, parent }) => [key, parent]), [["c", null]], "only the first copy, at the top");
	assert.equal(pickAt(placements, [], { x: 10, y: 10 }).node, "c");
	assert.equal(pickAt(placements, [], { x: 60, y: 10 }), null, "the other copies have no Handle");
	assert.deepEqual(parentSelection(results, ["c"]), [], "Esc clears: there is no level to step out to");
});

test("an effect inside a group keeps its Handles inside the group, and one that moves its marks moves them", () => {
	const doc = {
		nodes: {
			c: { component: "circle", data: { x: 10, y: 10, radius: 10 } },
			tint: { component: "recolour", data: {} },
			fx: { component: "shader", data: { x: 30, y: 40 } },
			g: { component: "group", data: { x: 100, y: 0 } },
			f: { component: "frame", data: {} },
		},
		edges: Object.fromEntries([...nest("c", "tint"), ...nest("tint", "fx"), ...nest("fx", "g"), ...nest("g", "f")]),
	};
	const results = evaluate(doc, components);
	const placements = framePlacements(results.f);
	assert.deepEqual(placements.map(({ key }) => key), ["g", "g/c"]);
	// The shader places its picture at (30, 40), and the group moves it by (100, 0).
	close(applyMatrix(placements[1].matrix, { x: 10, y: 10 }), { x: 140, y: 50 });
	assert.equal(placementHit(placements[1], { x: 140, y: 50 }), true);
	assert.deepEqual(parentSelection(results, ["c"]), ["g"]);
});

test("an effect with an error still passes its Handles on, and a level that errors holds them back", () => {
	const broken = { inputs: { marks: { kind: "marks", collect: true } }, outputs: { marks: { kind: "marks" } }, transform: () => { throw new Error("bad"); } };
	const brokenLevel = { ...broken, handles: "level" };
	const doc = (component) => ({
		nodes: { c: { component: "circle", data: { x: 10, y: 10, radius: 10 } }, fx: { component, data: {} }, f: { component: "frame", data: {} } },
		edges: Object.fromEntries([...nest("c", "fx"), ...nest("fx", "f")]),
	});
	const all = { ...components, broken, brokenLevel };
	assert.deepEqual(framePlacements(evaluate(doc("broken"), all).f).map(({ key }) => key), ["c"]);
	assert.deepEqual(framePlacements(evaluate(doc("brokenLevel"), all).f), []);
});

// ---- ADR 0028: Handles travel with marks.
const kit = { ...components, number: await import("../components/number/number.js") };
for (const id of ["create-variable", "read-variable", "create-function", "apply-function", "return"]) kit[id] = await import(`../components/${id}.js`);
const twoCircles = (edges, extra = {}) => ({
	nodes: { c: { component: "circle", data: { x: 10, y: 10, radius: 10 } }, f: { component: "frame", data: {} }, ...extra },
	edges: Object.fromEntries(edges),
});

test("a circle's Handle reaches a Frame along its marks edge alone, and its own Handle is no port", () => {
	const results = evaluate(twoCircles(nest("c", "f")), kit);
	assert.deepEqual(framePlacements(results.f).map(({ key }) => key), ["c"]);
	assert.equal("handle" in results.c.outputs, false);
	assert.equal(typeof results.c.ownHandle.mount, "function");
});

test("Muted Handles pass the marks but not the Handles; a muted edge passes neither", () => {
	const [[id, marks]] = nest("c", "f");
	const muted = evaluate(twoCircles([[id, { ...marks, handlesMuted: true }]]), kit);
	assert.equal(muted.f.outputs.marks.length, 1);
	assert.deepEqual(framePlacements(muted.f), []);
	const off = evaluate(twoCircles([[id, { ...marks, muted: true }]]), kit);
	assert.deepEqual([off.f.outputs.marks.length, framePlacements(off.f).length], [0, 0]);
});

test("a Frame with its Handles off shows none, but still passes them on to a Frame it feeds", () => {
	const doc = twoCircles([...nest("c", "f"), ...nest("f", "outer")], { outer: { component: "frame", data: {} } });
	doc.nodes.f.data = { handles: "off" };
	const results = evaluate(doc, kit);
	assert.deepEqual(framePlacements(results.f), []);
	assert.deepEqual(framePlacements(results.outer).map(({ key }) => key), ["f", "f/c"]);
});

test("Handles travel through a Variable, read by a Reference or a reader", () => {
	const doc = twoCircles(
		[
			edge("c", "marks", "w", "value"),
			["ref", { from: { variable: "shape" }, to: { node: "f", input: "marks" }, reference: true }],
			edge("r", "value", "g2", "marks"),
		],
		{
			w: { component: "create-variable", data: { name: "shape" } },
			r: { component: "read-variable", data: { name: "shape" } },
			g2: { component: "frame", data: {} },
		},
	);
	const results = evaluate(doc, kit);
	assert.deepEqual(framePlacements(results.f).map(({ node }) => node), ["c"]);
	assert.deepEqual(framePlacements(results.g2).map(({ node }) => node), ["c"]);
});

// ---- ADR 0034: Handles cross function calls, each call's copy reading that call's inputs.
const kaleidoscope = await import("../components/kaleidoscope.js");
// Function "dot": circle c with x from the argument, returned; two calls with x 10 and 30.
const dotDoc = (extra = {}, extraEdges = []) => ({
	nodes: {
		entry: { component: "create-function", data: { name: "dot", args: ["x"] } },
		c: { component: "circle", data: { x: 10, y: 10, radius: 10 } },
		ret: { component: "return", data: {} },
		a: { component: "apply-function", data: { name: "dot" } },
		b: { component: "apply-function", data: { name: "dot" } },
		na: { component: "number", data: { value: 10 } },
		nb: { component: "number", data: { value: 30 } },
		f: { component: "frame", data: {} },
		...extra,
	},
	edges: Object.fromEntries([
		edge("entry", "x", "c", "x"), edge("c", "marks", "ret", "marks"),
		edge("na", "value", "a", "x"), edge("nb", "value", "b", "x"),
		...extraEdges,
	]),
});

test("a body's Handles leave each call, one placement per call, reading that call's inputs", () => {
	const results = evaluate(dotDoc({}, [edge("a", "marks", "f", "marks"), edge("b", "marks", "f", "marks")]), { ...kit });
	const placements = framePlacements(results.f);
	assert.deepEqual(placements.map(({ node }) => node), ["c", "c"]);
	assert.equal(new Set(placements.map(({ key }) => key)).size, 2, "each call's copy has its own key");
	assert.deepEqual(placements.map((p) => placementInputs(p, results).x), [10, 30]);
	assert.equal(placementInputs({ node: "c" }, results).x, 10, "outside a call, the Board's own result");
});

test("Muted Handles on the edge after a call hide that call's Handles alone", () => {
	const [[id, marks]] = [edge("a", "marks", "f", "marks")];
	const results = evaluate(dotDoc({}, [[id, { ...marks, handlesMuted: true }], edge("b", "marks", "f", "marks")]), kit);
	assert.deepEqual(framePlacements(results.f).map((p) => placementInputs(p, results).x), [30]);
});

test("a kaleidoscope places each call's Handles on its own copy, and a nudge moves the shared body node once", () => {
	const doc = dotDoc({ k: { component: "kaleidoscope", data: { count: 2, radius: 0, centreX: 0, centreY: 0 } } }, [
		edge("a", "marks", "k", "marks"), edge("b", "marks", "k", "marks"), edge("k", "marks", "f", "marks"),
	]);
	const results = evaluate(doc, { ...kit, kaleidoscope });
	const inner = framePlacements(results.f).filter(({ node }) => node === "c");
	assert.equal(inner.length, 2);
	assert.notDeepEqual(inner[0].matrix, inner[1].matrix, "the second copy is turned half round");
	const nudge = nudgeParticipants(results, ["c"], {});
	assert.equal(nudge.length, 1);
	assert.equal(nudge[0].origin.x, 10);
});

test("an input can opt out of passing Handles on", () => {
	const shaped = { inputs: { marks: { kind: "marks", collect: true }, shape: { kind: "marks", collect: true, handles: false } }, outputs: { marks: { kind: "marks" } }, transform: ({ marks }) => ({ marks }) };
	const doc = twoCircles([edge("c", "marks", "fx", "shape"), edge("s", "marks", "fx", "marks"), ...nest("fx", "f")], {
		s: { component: "rect", data: { x: 0, y: 0, width: 5, height: 5 } },
		fx: { component: "shaped", data: {} },
	});
	assert.deepEqual(framePlacements(evaluate(doc, { ...kit, shaped }).f).map(({ node }) => node), ["s"]);
});

test("a component version that still declares a handle port keeps working by Handle edges", () => {
	const old = {
		schema: {},
		inputs: { marks: { kind: "marks", collect: true } },
		outputs: { marks: { kind: "marks" }, handle: { kind: "handle" } },
		transform: () => ({ marks: [], handle: { hit: () => true } }),
	};
	const doc = twoCircles([...nest("c", "old"), edge("old", "marks", "f", "marks")], { old: { component: "old", data: {} } });
	const results = evaluate(doc, { ...kit, old });
	assert.equal(typeof results.old.outputs.handle.hit, "function", "its handle stays an output, for its Handle edges");
	assert.deepEqual(framePlacements(results.f).map(({ node }) => node), ["old"], "only its own Handle leaves it");
});

test("updating to a version without a handle port drops that component's Handle edges", async () => {
	const { handleEdgesOf } = await import("../core/edits.js");
	const doc = {
		nodes: { c: { component: "core/circle" }, d: { component: "core/circle" }, f: { component: "core/frame" } },
		edges: {
			a: { from: { node: "c", output: "handle" }, to: { node: "f", input: "handle" } },
			b: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } },
			x: { from: { node: "d", output: "handle" }, to: { node: "f", input: "handle" } },
		},
	};
	assert.deepEqual(handleEdgesOf(doc, "core/circle").sort(), ["a", "x"]);
	assert.deepEqual(handleEdgesOf(doc, "core/frame").sort(), ["a", "x"]);
	assert.deepEqual(handleEdgesOf(doc, "core/rect"), []);
});

// ---- Levels that place each wire somewhere of its own.
const columns = await import("../components/columns.js");

test("a kaleidoscope places each wire's Handles on the first copy that draws it, and is entered like a group", () => {
	// Copies alternate circle, rect, circle, rect about (100, 100); copy 0 is straight up, copy 1 a quarter turn on.
	const doc = {
		nodes: {
			c: { component: "circle", data: { x: 0, y: 0, radius: 5 } },
			r: { component: "rect", data: { x: 0, y: 0, width: 10, height: 10 } },
			k: { component: "kaleidoscope", data: { count: 4, radius: 50, centreX: 100, centreY: 100 } },
			f: { component: "frame", data: {} },
		},
		edges: Object.fromEntries([...nest("c", "k"), ...nest("r", "k"), ...nest("k", "f")]),
	};
	const results = evaluate(doc, { ...components, kaleidoscope });
	const placements = framePlacements(results.f);
	assert.deepEqual(placements.map(({ key, parent }) => [key, parent]), [["k", null], ["k/c", "k"], ["k/r", "k"]]);
	const copies = results.k.outputs.marks;
	close(applyMatrix(placements[1].matrix, { x: 0, y: 0 }), applyMatrix(groupMatrix(copies[0]), { x: 0, y: 0 }));
	close(applyMatrix(placements[2].matrix, { x: 3, y: 4 }), applyMatrix(groupMatrix(copies[1]), { x: 3, y: 4 }));
	// The circle on copy 0 stands at (100, 50): a click picks the kaleidoscope, a double-click the circle.
	const at = applyMatrix(placements[1].matrix, { x: 0, y: 0 });
	assert.equal(pickAt(placements, [], at).node, "k");
	assert.equal(enterAt(placements, ["k"], at).node, "c");
});

test("a kaleidoscope with fewer copies than sources keeps the undrawn source's Handles back", () => {
	const doc = {
		nodes: {
			c: { component: "circle", data: { x: 0, y: 0, radius: 5 } },
			r: { component: "rect", data: { x: 0, y: 0, width: 10, height: 10 } },
			k: { component: "kaleidoscope", data: { count: 1 } },
			f: { component: "frame", data: {} },
		},
		edges: Object.fromEntries([...nest("c", "k"), ...nest("r", "k"), ...nest("k", "f")]),
	};
	assert.deepEqual(framePlacements(evaluate(doc, { ...components, kaleidoscope }).f).map(({ key }) => key), ["k", "k/c"]);
});

test("columns move each wire's Handles with its column", () => {
	const doc = {
		nodes: {
			a: { component: "rect", data: { x: 0, y: 0, width: 20, height: 10 } },
			b: { component: "rect", data: { x: 0, y: 0, width: 30, height: 10 } },
			cols: { component: "columns", data: { x: 5, y: 7, gap: 10 } },
			f: { component: "frame", data: {} },
		},
		edges: Object.fromEntries([...nest("a", "cols"), ...nest("b", "cols"), ...nest("cols", "f")]),
	};
	const placements = framePlacements(evaluate(doc, { ...components, columns }).f);
	assert.deepEqual(placements.map(({ key }) => key), ["cols", "cols/a", "cols/b"]);
	close(applyMatrix(placements[1].matrix, { x: 0, y: 0 }), { x: 5, y: 7 });
	close(applyMatrix(placements[2].matrix, { x: 0, y: 0 }), { x: 35, y: 7 }, "after the first column and the gap");
	assert.equal(enterAt(placements, ["cols"], { x: 40, y: 10 }).node, "b");
});
