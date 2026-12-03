import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOperations, containerIndex, insert, zoomView, viewWithDefaults } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";
import { toBoard, wheelZoom, rectBetween, marqueeHits, dropTarget, membershipPlan, moveOperations, dragTransaction, connectTransaction, addIntoFrameTransaction, frameSourcePlacement, resizedBounds, containerBox } from "../../app/board/gestures.js";
import { boardLayout, collapsedLayout, COLLAPSED, portAt, wireTarget, BORDER, TITLE, PORTS_PAD, ROW } from "../../app/board/layout.js";
import { visibleNodes, spotlightSet } from "../../app/board/filters.js";

const components = {
	"core/frame": { schema: { width: { kind: "number", default: 400 }, height: { kind: "number", default: 300 } }, inputs: { width: { kind: "number" }, height: { kind: "number" }, marks: { kind: "marks", collect: true } }, outputs: { marks: { kind: "marks" } }, container: "marks" },
	"core/rect": { schema: { x: { kind: "number" }, width: { kind: "number" } }, outputs: { marks: { kind: "marks" } } },
	"core/number": { schema: { value: { kind: "number" } }, outputs: { value: { kind: "number" } } },
};
const node = (component, x, y, extra = {}) => ({ component, x, y, data: {}, ...extra });
const doc = (nodes, edges = {}) => deepFreeze({ nodes, edges });

test("toBoard undoes pan and zoom; zooming around a point keeps the Board point under it still", () => {
	const view = viewWithDefaults({ pan: { x: 100, y: 50 }, zoom: 2 });
	assert.deepEqual(toBoard(view, { x: 10, y: 20 }, { x: 310, y: 170 }), { x: 100, y: 50 });
	const cursor = { x: 300, y: 150 };
	const under = toBoard(view, { x: 0, y: 0 }, cursor);
	assert.deepEqual(toBoard(zoomView(view, under, 4), { x: 0, y: 0 }, cursor), under);
	assert.ok(wheelZoom(1, -100) > 1 && wheelZoom(1, 100) < 1);
	assert.ok(Math.abs(wheelZoom(wheelZoom(1, -30), 30) - 1) < 1e-12);
	assert.equal(wheelZoom(1, 100), wheelZoom(1, 10)); // a mouse wheel notch is one small step
});

test("a marquee selects the boxes it touches, whichever way it was dragged", () => {
	const layout = { a: { x: 0, y: 0, width: 100, height: 50 }, b: { x: 200, y: 0, width: 100, height: 50 }, c: { x: 0, y: 200, width: 100, height: 50 } };
	assert.deepEqual(marqueeHits(rectBetween({ x: 90, y: 40 }, { x: 210, y: -10 }), layout), ["a", "b"]);
	assert.deepEqual(marqueeHits(rectBetween({ x: 120, y: 120 }, { x: 150, y: 150 }), layout), []);
});

test("a drop lands in the smallest Container box under the pointer, never in what is being dragged", () => {
	const d = doc({ outer: node("core/frame", 0, 0), inner: node("core/frame", 20, 20, { container: "outer" }), leaf: node("core/rect", 25, 25) });
	const layout = boardLayout(d, components);
	const index = containerIndex(d, components);
	const inInner = { x: layout.inner.x + 5, y: layout.inner.y + 5 };
	assert.equal(dropTarget(inInner, layout, index, ["leaf"]), "inner");
	assert.equal(dropTarget(inInner, layout, index, ["inner"]), "outer"); // inner is the one dragged
	assert.equal(dropTarget({ x: -500, y: -500 }, layout, index, ["leaf"]), null);
});

test("moving a Container moves what it holds; dropping into one makes a member and a Stub, pulling out removes both", () => {
	const d = doc({ f: node("core/frame", 0, 0), m: node("core/rect", 10, 10, { container: "f" }), r: node("core/rect", 300, 300) }, { s: { from: { node: "m", output: "marks" }, to: { node: "f", input: "marks" }, order: "V" } });
	const index = containerIndex(d, components);
	assert.deepEqual(moveOperations(d, ["f", "m"], 5, -5).map((op) => [op.path.join("/"), op.value]), [["nodes/f/x", 5], ["nodes/f/y", -5], ["nodes/m/x", 15], ["nodes/m/y", 5]]);
	assert.ok(index.descendantsOf("f").includes("m"));

	const joined = dragTransaction(d, components, ["r"], { dx: -290, dy: -290 }, "f", false);
	const after = applyOperations(d, joined.operations).document;
	assert.equal(after.nodes.r.container, "f");
	assert.deepEqual(Object.values(after.edges).filter((e) => e.from.node === "r").map((e) => e.to), [{ node: "f", input: "marks" }]);

	const left = dragTransaction(d, components, ["m"], { dx: 900, dy: 0 }, null, true);
	const out = applyOperations(d, left.operations).document;
	assert.equal(out.nodes.m.container, undefined);
	assert.deepEqual(Object.keys(out.edges), []);
	assert.equal(dragTransaction(d, components, ["m"], { dx: 900, dy: 0 }, null, false).name, "move nodes"); // a member leaves only on purpose
});

test("drawing a wire: ports are found by distance, a single-value input is replaced, a collecting one gains an edge", () => {
	const d = doc({ n: node("core/number", 0, 0), r: node("core/rect", 400, 0), f: node("core/frame", 0, 300), r2: node("core/rect", 400, 200) }, { old: { from: { node: "n", output: "value" }, to: { node: "r", input: "width" }, order: "V" } });
	const layout = boardLayout(d, components);
	const out = layout.r.outputs[0];
	assert.deepEqual(portAt(layout, { x: out.x + 3, y: out.y - 2 }, "output"), { node: "r", name: "marks" });
	assert.equal(portAt(layout, { x: out.x + 40, y: out.y }, "output"), null);
	assert.equal(out.y, BORDER + TITLE + PORTS_PAD + ROW / 2);
	assert.equal(layout.f.width, 400 + 2 * BORDER); // a Frame's paper fills it, flush // the first row of a node at y 0

	const replaced = applyOperations(d, connectTransaction(d, components, { node: "r2", name: "marks" }, { node: "r", name: "width" }).operations).document;
	assert.deepEqual(Object.values(replaced.edges).map((e) => e.from.node), ["r2"]);
	const into = connectTransaction(d, components, { node: "r", name: "marks" }, { node: "f", name: "marks" });
	const twice = applyOperations(applyOperations(d, into.operations).document, connectTransaction(applyOperations(d, into.operations).document, components, { node: "r2", name: "marks" }, { node: "f", name: "marks" }).operations).document;
	const marksEdges = Object.values(twice.edges).filter((e) => e.to.node === "f");
	assert.equal(marksEdges.length, 2);
	assert.ok(marksEdges[0].order < marksEdges[1].order);
	assert.throws(() => connectTransaction(d, components, { node: "r", name: "marks" }, { node: "r", name: "x" }), /itself/);
});

test("view filters: frames only, and focus on the selection's neighbours or everything linked to it", () => {
	const d = doc({ n: node("core/number", 0, 0), r: node("core/rect", 0, 0), f: node("core/frame", 0, 0), x: node("core/number", 0, 0) }, {
		a: { from: { node: "n", output: "value" }, to: { node: "r", input: "width" } },
		b: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" } },
		c: { from: { expression: "@x.value + 1" }, to: { node: "n", input: "value" } },
	});
	const view = (filters, nodes = [], mode = "graph") => viewWithDefaults({ filters, selection: { nodes, edges: [] }, mode });
	assert.deepEqual([...visibleNodes(d, view({ framesOnly: true }))], ["f"]);
	assert.deepEqual([...visibleNodes(d, view({ focus: "neighbours" }, ["r"]))].sort(), ["f", "n", "r"]);
	assert.deepEqual([...visibleNodes(d, view({ focus: "linked" }, ["r"]))].sort(), ["f", "n", "r", "x"]);
	assert.equal(visibleNodes(d, view({ focus: "selected" })).size, 4); // nothing selected: nothing to focus on
	assert.deepEqual([...visibleNodes(d, view({}, [], "tune"))], ["f"]); // Tune shows only Frames
	assert.deepEqual([...spotlightSet(d, "f")].sort(), ["f", "n", "r", "x"]);
	assert.equal(spotlightSet(d, null), null);
});

test("dropping several nodes at once joins them all; a member moved to another Container leaves the old Stub behind", () => {
	const d = doc({ f: node("core/frame", 0, 0), g: node("core/frame", 600, 0), a: node("core/rect", 300, 300), b: node("core/rect", 320, 320), m: node("core/rect", 10, 10, { container: "f" }) }, { s: { from: { node: "m", output: "marks" }, to: { node: "f", input: "marks" }, order: "V" } });
	const index = containerIndex(d, components);
	assert.deepEqual(membershipPlan(index, ["a", "b"], "f", false), { join: ["a", "b"], exit: [] });
	assert.deepEqual(membershipPlan(index, ["m"], "g", false), { join: [], exit: [] }); // a member moves out only on purpose
	const both = applyOperations(d, dragTransaction(d, components, ["a", "b"], { dx: 0, dy: 0 }, "f", false).operations).document;
	assert.deepEqual([both.nodes.a.container, both.nodes.b.container], ["f", "f"]);
	assert.equal(Object.values(both.edges).filter((e) => e.to.node === "f").length, 3);

	const moved = applyOperations(d, dragTransaction(d, components, ["m"], { dx: 600, dy: 0 }, "g", true).operations).document;
	assert.equal(moved.nodes.m.container, "g");
	assert.deepEqual(Object.values(moved.edges).map((e) => e.to.node), ["g"]); // the Stub into f is gone
});

test("connecting an already wired pair changes nothing", () => {
	const d = doc({ n: node("core/number", 0, 0), r: node("core/rect", 400, 0) }, { e: { from: { node: "n", output: "value" }, to: { node: "r", input: "width" }, order: "V" } });
	assert.deepEqual(connectTransaction(d, components, { node: "n", name: "value" }, { node: "r", name: "width" }).operations, []);
});

test("an output drag can aim at a visible node and chooses an input that fits", () => {
	const d = doc({
		r: node("core/rect", 0, 0),
		near: node("core/frame", 500, 0),
		far: node("core/frame", 1050, 0),
	});
	const layout = boardLayout(d, components);
	const from = layout.r.outputs[0];
	const shortOfNode = { x: 350, y: from.y };
	assert.deepEqual(wireTarget(layout, new Set(["near", "far"]), "r", shortOfNode, "output", from), { node: "near", name: "marks" });
	assert.deepEqual(wireTarget(layout, new Set(["far"]), "r", shortOfNode, "output", from), { node: "far", name: "marks" });
	assert.deepEqual(wireTarget(layout, new Set(["near"]), "r", { x: 600, y: 150 }, "output", from), { node: "near", name: "marks" });
	assert.equal(wireTarget(layout, new Set(["near"]), "r", { x: from.x + 5, y: from.y }, "output", from), null);
	const direct = { node: "near", name: "width" };
	assert.deepEqual(wireTarget(layout, new Set(["near"]), "r", shortOfNode, "output", from, direct), direct);
});

test("a node added with a lone Frame selected is wired into its marks, under the Frame's lowest source", () => {
	const specs = { "core/frame": { inputs: { marks: { kind: "marks", collect: true } } }, "core/circle": { outputs: { marks: { kind: "marks" } } }, "core/number": { outputs: { value: { kind: "number" } } } };
	const d = deepFreeze({ nodes: { f: { component: "core/frame", x: 500, y: 0, data: {} }, a: { component: "core/circle", x: 0, y: 0, data: {} } }, edges: { e: { from: { node: "a", output: "marks" }, to: { node: "f", input: "marks" }, order: "V" } } });
	assert.deepEqual(frameSourcePlacement(d.nodes.f, [{ x: 0, y: 0, height: 200 }]), { x: 0, y: 230 });
	assert.deepEqual(frameSourcePlacement(d.nodes.f, []), { x: 200, y: 0 });
	const add = [insert(["nodes", "circle1"], { component: "core/circle", x: 0, y: 230, data: {} })];
	const tx = addIntoFrameTransaction(d, specs, "f", { id: "circle1", name: "core/circle", operations: add });
	const after = applyOperations(d, tx.operations).document;
	const into = Object.values(after.edges).filter((edge) => edge.to.node === "f").map((edge) => edge.from.node);
	assert.deepEqual(into.sort(), ["a", "circle1"]); // the Frame collects: the first wire stays
	assert.equal(addIntoFrameTransaction(d, specs, "f", { id: "n", name: "core/number", operations: [] }), null);
});

test("a resize handle drag: east and south grow, west and north move the corner, never below the least size", () => {
	const start = { x: 100, y: 50, width: 200, height: 150 };
	assert.deepEqual(resizedBounds(start, "se", 40, 30), { width: 240, height: 180 });
	assert.deepEqual(resizedBounds(start, "nw", 40, 30), { width: 160, x: 140, height: 120, y: 80 });
	assert.deepEqual(resizedBounds(start, "e", -500, 0), { width: 120 });
});

test("collapsed layout: a folded node keeps its title bar, a collapsed Container takes its members into its header strip", () => {
	const d = deepFreeze({
		nodes: { f: { component: "core/frame", x: 400, y: 0, data: {} }, r: { component: "core/rect", x: 420, y: 400, data: {}, container: "f" }, n: { component: "core/number", x: 0, y: 0, data: {} } },
		edges: {},
	});
	const open = boardLayout(d, components);
	const index = containerIndex(d, components);
	const folded = collapsedLayout(open, (id) => id === "n", index, (id) => containerBox(id, open, index));
	assert.equal(folded.n.height, BORDER * 2 + TITLE);
	assert.ok(folded.n.outputs.every((port) => port.y === BORDER + TITLE / 2));
	const box = containerBox("f", open, index);
	const shut = collapsedLayout(open, (id) => id === "f", index, (id) => containerBox(id, open, index));
	assert.deepEqual(shut.f.strip, { x: box.x, y: box.y, ...COLLAPSED });
	assert.equal(shut.r.away, true);
	assert.equal(shut.f.away, false);
	assert.deepEqual(shut.r.outputs.map((port) => port.x), [box.x + COLLAPSED.width]);
});
