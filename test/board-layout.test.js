import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeShown, nodePosition, nodePort, regionSelection, pastePlacement, spotlightScale } from "../core/board-layout.js";
import { focusSet } from "../core/focus.js";

test("nodeShown honours pins, tune Frames and each Focus result", () => {
	const document = { nodes: { a: {}, b: {}, c: {} }, edges: { e: { from: { node: "a" }, to: { node: "b" } } } };
	for (let focus = 0; focus < 4; focus++) {
		const visible = focusSet(document, ["a"], focus);
		for (const id of Object.keys(document.nodes)) assert.equal(nodeShown({ id, visible }), !visible || visible.has(id));
	}
	assert.equal(nodeShown({ id: "c", visible: new Set(), pinned: true }), true);
	assert.equal(nodeShown({ id: "a", tune: true, frame: false }), false);
	assert.equal(nodeShown({ id: "a", tune: true, frame: true }), true);
});

test("nodePosition prefers pins, then grid, then saved position", () => {
	const node = { x: 10, y: 20 }, grid = { x: 30, y: 40 }, view = { pan: { x: 10, y: 20 }, zoom: 2 };
	assert.deepEqual(nodePosition({ node }), node);
	assert.deepEqual(nodePosition({ node, grid }), grid);
	assert.deepEqual(nodePosition({ node, grid, pin: { x: 50, y: 60 }, view }), { x: 20, y: 20 });
});

test("nodePort uses rows, Frame title, hidden names and pinned screen coordinates", () => {
	const args = { node: { x: 10, y: 20, component: "frame" }, size: { width: 100 }, names: ["a", "b"], side: "output", name: "b" };
	assert.deepEqual(nodePort(args), { x: 110, y: 83 }); // a Frame's second row: 1 + 24 + 2, then 24 + 12
	assert.deepEqual(nodePort({ ...args, noPortNames: true }), { x: 110, y: 51.5 });
	assert.deepEqual(nodePort({ ...args, pin: { x: 50, y: 60 }, view: { pan: { x: 10, y: 20 }, zoom: 2 } }), { x: 70, y: 51.5 });
});


test("regionSelection catches overlaps, sampled routes and visible Ties, excluding pinned and hidden nodes", () => {
	const result = regionSelection({ x0: 10, y0: 10, x1: 0, y1: 0 }, {
		nodeIds: ["a", "b", "pin", "hidden"],
		edges: { e: { from: { node: "a" }, to: { node: "b" } }, broken: { from: { node: "a" }, to: { node: "missing" } } },
		ties: { t: { x: 5, y: 5 }, hidden: { x: 5, y: 5 }, outside: { x: 20, y: 20 } },
		pinned: (id) => id === "pin", shown: (id) => id !== "hidden",
		position: () => ({ x: 5, y: 5 }), size: () => ({ width: 10, height: 10 }),
		route: () => [{ x: -10, y: 5 }, { x: 20, y: 5 }], tieShown: (id) => id !== "hidden",
	});
	assert.deepEqual(result, { nodes: ["a", "b"], edges: ["e"], ties: ["t"] });
});

test("pastePlacement cascades and resets on a moved view", () => {
	let state = { key: null, count: 0 };
	for (const amount of [30, 60, 90]) {
		const result = pastePlacement(state, "copy", { x: 0, y: 0 }, { x: 0, y: 0 });
		assert.deepEqual(result.offset, { dx: amount, dy: amount });
		state = result.state;
	}
	const moved = pastePlacement(state, "copy", { x: 0, y: 0 }, { x: 12.4, y: -3.6 });
	assert.deepEqual(moved.offset, { dx: 12, dy: -4 });
	assert.deepEqual(pastePlacement(moved.state, "copy", { x: 0, y: 0 }, { x: 12.4, y: -3.6 }).offset, { dx: 42, dy: 26 });
});

test("spotlightScale never enlarges and fits large Frames", () => {
	assert.equal(spotlightScale({ width: 100, height: 100 }, { width: 500, height: 500 }), 1);
	assert.equal(spotlightScale({ width: 930, height: 100 }, { width: 500, height: 500 }), 0.5);
	assert.equal(spotlightScale({ width: 100, height: 930 }, { width: 500, height: 500 }), 0.5);
});

test("actionableNodes is Board-visible OR actually listed in tune Outline, not hidden selections", async () => {
 const { actionableNodes, listedOutline } = await import("../core/board-layout.js");
 const { levelFlags } = await import("../core/view-level.js");
 const selected = ["frame", "row", "hidden", "pin"];
 const groups = [{ key: "circle", nodes: [{ id: "row" }] }];
 const listed = listedOutline(groups, true);
 const shown = (id) => nodeShown({ id, tune: true, frame: id === "frame", pinned: id === "pin" });
 assert.deepEqual(actionableNodes(selected, { shown, listed }), ["frame", "row", "pin"]);
 for (const level of [0, 1, 2]) {
  const flags = levelFlags(level);
  assert.deepEqual(actionableNodes(selected, { shown: (id) => nodeShown({ id, frame: id === "frame", pinned: id === "pin", flags }) }), ["frame", "pin"]);
 }
 assert.deepEqual(actionableNodes(selected, { shown: (id) => nodeShown({ id, visible: new Set(["frame"]) }) }), ["frame"]);
 assert.equal(nodeShown({ id: "hidden", flags: levelFlags(3), display: false }), false);
});

for (const kind of ["nodes", "edges", "ties"]) test(`regionSelection independently catches ${kind}`, () => {
 const args = { nodeIds: ["a", "b", "pin", "hidden"], edges: {}, ties: {}, pinned: (id) => id === "pin", shown: (id) => id !== "hidden", position: () => ({ x: 5, y: 5 }), size: () => ({ width: 10, height: 10 }), route: () => [{ x: -10, y: 5 }, { x: 20, y: 5 }], tieShown: () => true };
 if (kind === "edges") { args.edges = { e: { from: { node: "a" }, to: { node: "b" } } }; args.position = () => ({ x: 50, y: 50 }); }
 if (kind === "ties") { args.ties = { t: { x: 5, y: 5 } }; args.position = () => ({ x: 50, y: 50 }); }
 assert.deepEqual(regionSelection({ x0: 0, y0: 0, x1: 10, y1: 10 }, args), { nodes: kind === "nodes" ? ["a", "b"] : [], edges: kind === "edges" ? ["e"] : [], ties: kind === "ties" ? ["t"] : [] });
});

test("resize and view-grid decisions clamp and preserve the opposite resize corner", async () => {
 const { resizedNode, boardDelta, viewGridPoint, viewGridSelection, gridCursor, wheelZoom, stepLevel, stepFocus, movedPastClick, regionBounds } = await import("../core/board-layout.js");
 assert.deepEqual(resizedNode({ x: 10, y: 20 }, { width: 200, height: 100 }, "nw", 100, 80, 2, 180, 90), { width: 180, x: 30, height: 90, y: 30 });
 assert.deepEqual(boardDelta(10, -20, 2), { dx: 5, dy: -10 });
 assert.deepEqual(viewGridPoint({ x: -10, y: 999 }, 7, 4, 14), { x: 0, y: 42 });
 assert.deepEqual(viewGridSelection(gridCursor(2, 3, 7, 14), 7, 14), { level: 2, focus: 3 });
 assert.equal(wheelZoom(1, 1000), wheelZoom(1, 10));
 assert.equal(stepLevel(0, "ArrowRight", 7), 0);
 assert.equal(stepFocus(3, "ArrowDown", 4), 3);
 assert.equal(movedPastClick(1, 1), false);
 assert.equal(movedPastClick(4, 0), true);
 assert.deepEqual(regionBounds({ x0: 10, y0: 20, x1: 0, y1: 0 }), { left: 0, top: 0, width: 10, height: 20 });
});

test("frameSourcePlacement puts a new source under the lowest one feeding the Frame, else to the Frame's left", async () => {
	const { frameSourcePlacement } = await import("../core/board-layout.js");
	const frame = { x: 1000, y: 200 };
	assert.deepEqual(frameSourcePlacement(frame, []), { x: 1000 - 180 - 120, y: 200 });
	const sources = [{ x: 500, y: 100, height: 80 }, { x: 520, y: 150, height: 200 }, { x: 600, y: 300, height: 10 }];
	assert.deepEqual(frameSourcePlacement(frame, sources), { x: 520, y: 150 + 200 + 30 });
});
