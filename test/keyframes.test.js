import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import { applyTransaction } from "./support/frozen-operations.js";
import { EASINGS, fitRange, sortedKeys, tracksFrom, valueAt, wrapTime } from "../components/keyframes/curve.js";
import * as keyframes from "../components/keyframes/keyframes.js";
import { addKey, addTrack, changeKey, removeKey, removeTrack, renameTrack, uniqueName } from "../components/keyframes/tracks.js";
import { id as numberId, schema, inputs, outputs, transform } from "../components/number/number.js";
import * as timeNode from "../components/time.js";

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
const two = [
	{ t: 1, value: 10, ease: "linear" },
	{ t: 3, value: 30, ease: "linear" },
];
const ease = (name) => (t) => valueAt([{ t: 0, value: 0, ease: name }, { t: 2, value: 100 }], t, { duration: 2 });

test("linear runs straight between two keys", () => {
	near(valueAt(two, 2, {}), 20);
	near(valueAt(two, 1.5, {}), 15);
});

test("a key with no ease, or an unknown one, is linear", () => {
	near(valueAt([{ t: 0, value: 0 }, { t: 2, value: 10 }], 1, {}), 5);
	near(valueAt([{ t: 0, value: 0, ease: "wobble" }, { t: 2, value: 10 }], 1, {}), 5);
});

test("hold steps: the value stays until the next key, which it takes on arrival", () => {
	const at = ease("hold");
	assert.equal(at(0), 0);
	assert.equal(at(1.999), 0);
	assert.equal(at(2), 100);
});

test("ease-in starts slow, ease-out starts fast, ease-in-out is slow at both ends", () => {
	near(ease("ease-in")(1), 12.5);
	near(ease("ease-out")(1), 87.5);
	near(ease("ease-in-out")(0.5), 6.25); // u = 0.25
	near(ease("ease-in-out")(1), 50);
	near(ease("ease-in-out")(1.5), 93.75);
});

test("every easing but hold reaches the next key's value and starts at the first", () => {
	for (const name of ["linear", "ease-in", "ease-out", "ease-in-out"]) {
		near(EASINGS[name](0), 0);
		near(EASINGS[name](1), 1);
	}
});

test("before the first key the track holds the first value", () => {
	assert.equal(valueAt(two, 0, {}), 10);
	assert.equal(valueAt(two, -5, {}), 10);
});

test("an empty track has no value", () => {
	assert.equal(valueAt([], 1, {}), undefined);
	assert.equal(valueAt(undefined, 1, {}), undefined);
});

test("a single key holds its value everywhere", () => {
	assert.equal(valueAt([{ t: 2, value: 7 }], 0, {}), 7);
	assert.equal(valueAt([{ t: 2, value: 7 }], 99, {}), 7);
});

test("after the last key, hold keeps the last value", () => {
	assert.equal(valueAt(two, 3, { duration: 4, after: "hold" }), 30);
	assert.equal(valueAt(two, 100, { duration: 4, after: "hold" }), 30);
	assert.equal(valueAt(two, 100, { duration: 4 }), 30);
});

test("loop starts again from 0 once time passes the duration", () => {
	const keys = [{ t: 0, value: 0 }, { t: 4, value: 40 }];
	const at = (t) => valueAt(keys, t, { duration: 4, after: "loop" });
	near(at(4), 40); // the end of the timeline still shows its last key
	near(at(5), 10);
	near(at(9), 10);
	near(at(8.5), 5);
});

test("pingpong runs back and forth", () => {
	const keys = [{ t: 0, value: 0 }, { t: 4, value: 40 }];
	const at = (t) => valueAt(keys, t, { duration: 4, after: "pingpong" });
	near(at(5), 30);
	near(at(7), 10);
	near(at(8), 0);
	near(at(9), 10);
});

test("loop and pingpong leave the time inside the duration alone", () => {
	for (const after of ["loop", "pingpong"]) near(valueAt(two, 2, { duration: 4, after }), 20);
});

test("wrapTime folds time by `after`", () => {
	assert.equal(wrapTime(3, { duration: 4, after: "loop" }), 3);
	near(wrapTime(5, { duration: 4, after: "loop" }), 1);
	near(wrapTime(5, { duration: 4, after: "pingpong" }), 3);
	assert.equal(wrapTime(5, { duration: 4, after: "hold" }), 5);
	assert.equal(wrapTime(5, {}), 5);
});

test("unsorted keys are read in time order", () => {
	const unsorted = [two[1], { t: 0, value: 0 }, two[0]];
	near(valueAt(unsorted, 2, {}), 20);
	near(valueAt(unsorted, 0.5, {}), 5);
	assert.deepEqual(sortedKeys(unsorted).map((key) => key.t), [0, 1, 3]);
});

test("two keys at one time take the later one", () => {
	const keys = [{ t: 1, value: 10 }, { t: 1, value: 99 }, { t: 3, value: 30 }];
	assert.equal(valueAt(keys, 1, {}), 99);
	assert.equal(valueAt(keys, 0, {}), 99);
	near(valueAt(keys, 2, {}), 64.5);
});

test("keys that cannot be read are left out", () => {
	const keys = [{ t: "x", value: 1 }, { t: 1, value: NaN }, null, { t: 2, value: 5 }];
	assert.equal(valueAt(keys, 0, {}), 5);
});

test("fitRange pads the lowest and highest key values by 10%, and a flat track spans its value ± 1", () => {
	const fit = fitRange([{ t: 0, value: 20 }, { t: 1, value: 120 }, { t: 2, value: 70 }]);
	near(fit.lo, 10);
	near(fit.hi, 130);
	assert.deepEqual(fitRange([{ t: 0, value: 5 }, { t: 1, value: 5 }]), { lo: 4, hi: 6 });
	assert.deepEqual(fitRange([{ t: 0, value: 5 }]), { lo: 4, hi: 6 });
	assert.deepEqual(fitRange([]), { lo: -1, hi: 1 });
});

// ---- the component

const components = { keyframes, time: timeNode, number: { id: numberId, schema, inputs, outputs, transform } };
const track = (name, keys) => ({ name, keys });
const run = (data, { time = 0, nodes = {}, edges = {} } = {}) =>
	evaluate({ nodes: { k: { component: "keyframes", data }, ...nodes }, edges, variables: {}, functions: {} }, components, { time }).k;

test("keyframes outputs one number per track, named after it, at the Clock's time", () => {
	const data = { duration: 4, tracks: [track("pitch", two), track("yaw", [{ t: 0, value: 0 }, { t: 2, value: 90 }])] };
	assert.deepEqual(run(data, { time: 2 }).outputs, { pitch: 20, yaw: 90 });
	assert.deepEqual(run(data, { time: 1 }).outputs, { pitch: 10, yaw: 45 });
});

test("a track with no keys, no name or a bad shape outputs nothing", () => {
	const data = { tracks: [track("empty", []), track("", two), { name: "nokeys" }, track("ok", two), null] };
	assert.deepEqual(run(data, { time: 2 }).outputs, { ok: 20 });
	assert.deepEqual(run({}, { time: 2 }).outputs, {});
});

test("node data defaults: 4 seconds, hold after, no tracks", () => {
	assert.equal(keyframes.schema.duration.default, 4);
	assert.equal(keyframes.schema.after.default, "hold");
	assert.deepEqual(keyframes.schema.tracks.default, []);
	assert.equal(keyframes.time, true);
});

test("after follows the node's data", () => {
	const data = { duration: 2, after: "loop", tracks: [track("a", [{ t: 0, value: 0 }, { t: 2, value: 20 }])] };
	near(run(data, { time: 3 }).outputs.a, 10);
	near(run({ ...data, after: "hold" }, { time: 3 }).outputs.a, 20);
});

test("the same time and data always give the same outputs", () => {
	const data = { tracks: [track("a", two)] };
	assert.deepEqual(run(data, { time: 1.7 }).outputs, run(data, { time: 1.7 }).outputs);
});

test("a wired time replaces the Clock's, an unwired one never does", () => {
	const data = { tracks: [track("a", two)] };
	const wired = {
		nodes: { n: { component: "number", data: { value: 3 } } },
		edges: { e: { from: { node: "n", output: "value" }, to: { node: "k", input: "time" } } },
	};
	assert.deepEqual(run(data, { time: 1, ...wired }).outputs, { a: 30 });
	assert.deepEqual(run(data, { time: 1 }).outputs, { a: 10 });
	// a wired 0 is still wired
	wired.nodes.n.data.value = 0;
	assert.deepEqual(run(data, { time: 2, ...wired }).outputs, { a: 10 });
});

test("a track's output feeds another node by its name", () => {
	const data = { tracks: [track("pitch", two)] };
	const doc = {
		nodes: { k: { component: "keyframes", data }, n: { component: "number", data: { value: 0 } } },
		edges: { e: { from: { node: "k", output: "pitch" }, to: { node: "n", input: "value" } } },
		variables: {},
		functions: {},
	};
	assert.deepEqual(evaluate(doc, components, { time: 2 }).n.outputs, { value: 20 });
});

test("wired tracks replace the node's own, as a list of tracks or keys by track name", () => {
	// A node that makes keys: it sends whatever its data holds.
	const maker = { id: "maker", schema: {}, inputs: {}, outputs: { tracks: { kind: "keyframes" } }, transform: (_inputs, data) => ({ tracks: data.sent }) };
	const kit = { ...components, maker };
	const fed = (sent) =>
		evaluate(
			{
				nodes: { k: { component: "keyframes", data: { tracks: [track("own", two)] } }, m: { component: "maker", data: { sent } } },
				edges: { e: { from: { node: "m", output: "tracks" }, to: { node: "k", input: "tracks" } } },
				variables: {},
				functions: {},
			},
			kit,
			{ time: 2 },
		).k;
	assert.deepEqual(fed([track("pitch", two)]).outputs, { pitch: 20 }, "the node's own track is gone while tracks are wired");
	assert.deepEqual(fed({ pitch: two, yaw: [{ t: 0, value: 5 }] }).outputs, { pitch: 20, yaw: 5 });
	assert.deepEqual(fed("nonsense").outputs, {});
	assert.deepEqual(fed([track("pitch", two)]).wired, ["tracks"]);
	assert.deepEqual(run({ tracks: [track("own", two)] }, { time: 2 }).outputs, { own: 20 }, "unwired, the node's own tracks play");
});

test("tracksFrom reads a list of tracks or an object of keys by name, and nothing else", () => {
	assert.deepEqual(tracksFrom({ a: two, b: "no keys" }), [track("a", two), track("b", [])]);
	assert.deepEqual(tracksFrom([track("a", two), null, 3, [1]]), [track("a", two)]);
	for (const value of [undefined, null, 4, "a"]) assert.deepEqual(tracksFrom(value), []);
});

// ---- edits to tracks

test("addKey takes the track's current value, so the output does not jump", () => {
	const added = addKey(two, 2, { duration: 4 });
	assert.deepEqual(added.keys.map((key) => [key.t, key.value]), [[1, 10], [2, 20], [3, 30]]);
	assert.equal(added.index, 1);
	assert.deepEqual(addKey([], 1, { value: 0 }).keys, [{ t: 1, value: 0, ease: "linear" }]);
});

test("addKey on an existing time replaces that key, and eases like the key before it", () => {
	const keys = [{ t: 0, value: 0, ease: "hold" }, { t: 2, value: 5, ease: "linear" }];
	assert.equal(addKey(keys, 1, {}).keys[1].ease, "hold");
	const onTop = addKey(keys, 2, {});
	assert.equal(onTop.keys.length, 2);
	assert.equal(onTop.keys[1].value, 5);
});

test("changeKey re-sorts and says where the key went", () => {
	const keys = [{ t: 0, value: 0 }, { t: 1, value: 1 }, { t: 2, value: 2 }];
	const moved = changeKey(keys, 0, { t: 1.5 });
	assert.deepEqual(moved.keys.map((key) => key.value), [1, 0, 2]);
	assert.equal(moved.index, 1);
	assert.equal(keys[0].t, 0); // the original is untouched
	assert.deepEqual(removeKey(keys, 1).map((key) => key.value), [0, 2]);
});

test("uniqueName and addTrack never reuse a name; a new track starts with one key", () => {
	assert.equal(uniqueName([]), "track");
	assert.equal(uniqueName([track("track", [])]), "track 2");
	const tracks = addTrack([track("track", two)], 1.5);
	assert.deepEqual(tracks[1], { name: "track 2", keys: [{ t: 1.5, value: 0, ease: "linear" }] });
});

const edges = [
	["e1", { from: { node: "k", output: "pitch" }, to: { node: "s", input: "cameraPitch" } }],
	["e2", { from: { node: "k", output: "yaw" }, to: { node: "s", input: "cameraYaw" } }],
];
const tracks = [track("pitch", two), track("yaw", two)];

test("renaming a track moves the edges leaving it, in the same transaction", () => {
	const renamed = renameTrack(tracks, 0, "tilt", edges);
	assert.deepEqual(renamed.tracks.map((item) => item.name), ["tilt", "yaw"]);
	assert.deepEqual(renamed.operations, [{ type: "set", path: ["edges", "e1", "from", "output"], value: "tilt" }]);

	const document = { nodes: { k: { data: { tracks } } }, edges: Object.fromEntries(edges) };
	const after = applyTransaction(document, {
		operations: [{ type: "set", path: ["nodes", "k", "data", "tracks"], value: renamed.tracks }, ...renamed.operations],
	});
	assert.equal(after.edges.e1.from.output, "tilt");
	assert.equal(after.edges.e2.from.output, "yaw");
});

test("a rename to an empty, unchanged or taken name does nothing", () => {
	assert.equal(renameTrack(tracks, 0, "", edges), null);
	assert.equal(renameTrack(tracks, 0, "pitch", edges), null);
	assert.equal(renameTrack(tracks, 0, "yaw", edges), null);
});

test("removing a track removes the edges leaving it", () => {
	const removed = removeTrack(tracks, 1, edges);
	assert.deepEqual(removed.tracks.map((item) => item.name), ["pitch"]);
	assert.deepEqual(removed.operations, [{ type: "remove", path: ["edges", "e2"] }]);
});

test("edges stay while another track still carries the output name", () => {
	const twins = [track("a", two), track("a", two)];
	const own = [["e", { from: { node: "k", output: "a" }, to: { node: "s", input: "x" } }]];
	assert.deepEqual(removeTrack(twins, 0, own).operations, []);
	assert.deepEqual(renameTrack(twins, 0, "b", own).operations, []);
});

test("the standard easings start at 0 and end at 1; inExpo is 2^(10u − 10)", async () => {
	const { EASINGS } = await import("../components/keyframes/curve.js");
	for (const [name, fn] of Object.entries(EASINGS)) {
		if (name === "hold") continue;
		near(fn(0), 0, `${name}(0)`);
		near(fn(1), 1, `${name}(1)`);
	}
	near(EASINGS.inExpo(0.5), 2 ** -5);
	near(ease("inExpo")(1), 100 * 2 ** -5, "a key eased inExpo is about 3% of the way at the halfway time");
	assert.ok(EASINGS.outBack(0.8) > 1, "back overshoots the end");
	assert.ok(EASINGS.inBack(0.2) < 0, "and pulls back below the start");
});

test("a key's ease may be a CSS linear(…): its points, evenly spaced or placed by percentage", async () => {
	const { linearEasing } = await import("../components/keyframes/curve.js");
	const even = linearEasing("linear(0, 0.5, 1)");
	near(even(0.25), 0.25);
	near(even(0.75), 0.75);
	const placed = linearEasing("linear(0, 0.8 20%, 1)");
	near(placed(0.2), 0.8);
	near(placed(0.6), 0.9);
	assert.equal(linearEasing("linear(0)"), null);
	assert.equal(linearEasing("cubic-bezier(0,0,1,1)"), null);
	assert.equal(linearEasing("linear(0, x, 1)"), null);
	near(valueAt([{ t: 0, value: 0, ease: "linear(0, 0.8 20%, 1)" }, { t: 1, value: 10 }], 0.2, {}), 8);
});
