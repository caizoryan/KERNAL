// Playback and lens behavior through Core's real keyframes and time components.

import test from "node:test";
import assert from "node:assert/strict";
import "../../scripts/core-imports.js";
import { compileGraph, evaluateGraph } from "../../engine/index.js";
import { routeHandleEdits } from "../../engine/handles.js";
import { placeStack, dropIndex } from "../../sdk/stack-layout.js";

test("Clock time interpolates keys and a paused downstream edit writes one key", async () => {
	const [keyframes, time] = await Promise.all([import("../../components/core/keyframes/keyframes.js"), import("../../components/core/time/time.js")]);
	const tracks = [{ name: "width", keys: [{ t: 0, value: 0, ease: "linear" }, { t: 4, value: 40, ease: "linear" }] }];
	const document = {
		nodes: { time: { component: "core/time", data: { speed: 2 } }, keys: { component: "core/keyframes", data: { tracks } }, rect: { component: "core/rect", data: {} } },
		edges: {
			time: { from: { node: "time", output: "seconds" }, to: { node: "keys", input: "time" } },
			width: { from: { node: "keys", output: "width" }, to: { node: "rect", input: "width" }, handles: true },
		},
	};
	const components = { "core/keyframes": keyframes, "core/time": time, "core/rect": { schema: { width: { kind: "number" } } } };
	const result = evaluateGraph(compileGraph(document, components), { document, time: 0.5 });
	assert.equal(result.outputs.keys.width, 10);
	const edits = { rect: { width: 12 } };
	assert.deepEqual(routeHandleEdits(result, document, edits, { playing: true }), {});
	assert.deepEqual(routeHandleEdits(result, document, edits).keys.tracks[0].keys, [tracks[0].keys[0], { t: 1, value: 12, ease: "linear" }, tracks[0].keys[1]]);
});

test("Rows and columns share placement, moving each item by its own bounds", () => {
	const mark = (x, y, width, height) => [{ type: "rect", x, y, width, height }];
	const fields = { x: 20, y: 30, gap: 5, marks: [mark(1, 2, 10, 20), mark(7, 9, 8, 9)] };
	const rows = placeStack(fields, "y");
	const columns = placeStack(fields, "x", 15);
	assert.deepEqual(rows.map(({ dx, dy }) => [dx, dy]), [[19, 28], [13, 46]]);
	assert.deepEqual(columns.map(({ dx, dy }) => [dx, dy]), [[19, 28], [33, 21]]);
	assert.equal(dropIndex(rows, "y", 0, 25), 1);
	assert.equal(dropIndex(columns, "x", 1, -30), 0);
});

test("keyframes skips unsafe track names, clamps editOutput time, and updates outgoing wires on track rename/remove", async () => {
	const [keyframes, trackOps] = await Promise.all([import("../../components/core/keyframes/keyframes.js"), import("../../sdk/keyframe-tracks.js")]);
	const tracks = [{ name: "__proto__", keys: [{ t: 0, value: 99 }] }, { name: "x", keys: [{ t: 0, value: 0 }, { t: 2, value: 20 }] }];
	assert.deepEqual(keyframes.outputPorts({ tracks }), { x: { kind: "number" } });
	assert.deepEqual(keyframes.transform({}, { tracks, duration: 2 }, { time: 1 }), { x: 10 });
	const edit = keyframes.editOutput("x", 50, { inputs: {}, data: { tracks, duration: 2, after: "hold" }, wired: [], time: 5, stored: { tracks } });
	const merged = edit.merge(tracks, new Map([[1, 50]]));
	assert.equal(merged[1].keys.at(-1).t, 2);
	assert.equal(merged[1].keys.at(-1).value, 50);
	const edges = [["e1", { from: { node: "k", output: "x" }, to: { node: "r", input: "x" } }]];
	const renamed = trackOps.renameTrack(tracks, 1, "pos", edges);
	assert.deepEqual(renamed.operations, [{ type: "set", path: ["edges", "e1", "from", "output"], value: "pos" }]);
	const removed = trackOps.removeTrack(tracks, 1, edges);
	assert.deepEqual(removed.operations, [{ type: "remove", path: ["edges", "e1"] }]);
});
