import assert from "node:assert/strict";
import test from "node:test";
import * as circle from "../components/circle/circle.js";
import * as dimension from "../components/dimension.js";
import * as frame from "../components/frame/frame.js";
import * as keyframes from "../components/keyframes/keyframes.js";
import * as map from "../components/map.js";
import * as markdown from "../components/markdown/markdown.js";
import * as number from "../components/number/number.js";
import * as slider from "../components/slider/slider.js";
import * as slider2D from "../components/slider2D/slider2D.js";
import * as string from "../components/string.js";
import * as text from "../components/text/text.js";
import { editGesture } from "../core/edit-gesture.js";
import { muteHandles } from "../core/edits.js";
import { createEvaluator, evaluate } from "../core/evaluate.js";
import { blockedHandleInputs, routeHandleEdits } from "../core/handle-edits.js";
import { framePlacements, groupMoveFields, nudgeParticipants } from "../core/handles.js";
import { applyTransaction, applyWithInverse } from "../core/operations.js";

const components = { circle, dimension, frame, keyframes, map, markdown, number, slider, slider2D, string, text };
const node = (component, data = {}) => ({ component, data });
const wire = (from, output, to, input, options) => ({ from: { node: from, output }, to: { node: to, input }, ...options });
const sketch = () => ({
	nodes: { s: node("slider", { value: 20, max: 100 }), c: node("circle", { x: 5, y: 10 }), f: node("frame") },
	edges: { value: wire("s", "value", "c", "x"), marks: wire("c", "marks", "f", "marks") },
});
const toggle = (document, id) => applyTransaction(document, muteHandles(document, [id]));
const move = (results, dx, dy) => groupMoveFields(nudgeParticipants(results, ["c"]), dx, dy);

test("the same Handles toggle allows editing through a value wire without muting its value or adding a Frame placement", () => {
	let document = sketch();
	const evaluator = createEvaluator(components, { schedule: (run) => run() });
	const update = () => { evaluator.update(document); return evaluator.results(); };
	let results = update();
	assert.equal(results.c.inputs.x, 20);
	assert.deepEqual(move(results, 8, 3), { c: { y: 13 } });

	document = toggle(document, "value");
	assert.equal(document.edges.value.handlesMuted, false);
	results = update();
	assert.deepEqual(framePlacements(results.f).map(({ node }) => node), ["c"]);
	assert.deepEqual(routeHandleEdits(results, move(results, 8, 3)), { s: { value: 28 }, c: { y: 13 } });

	document = toggle(document, "value");
	assert.equal(document.edges.value.handlesMuted, undefined);
	results = update();
	assert.equal(results.c.inputs.x, 20);
	assert.deepEqual(move(results, 8, 3), { c: { y: 13 } });
});

test("every hop must enable Handles, and a drag through Number previews and commits one undoable edit to Slider and Circle", () => {
	let document = sketch();
	document.nodes.n = node("number", { value: 999 });
	document.edges.value = wire("n", "value", "c", "x", { handlesMuted: false });
	document.edges.upstream = wire("s", "value", "n", "value");
	let results = evaluate(document, components);
	assert.deepEqual(blockedHandleInputs(results, "c"), ["x"]);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 60 } }), {});

	document = toggle(document, "upstream");
	results = evaluate(document, components);
	const participants = nudgeParticipants(results, ["c"]);
	const commits = [];
	let preview;
	const gesture = editGesture({
		document: () => document,
		route: (edits) => routeHandleEdits(results, edits),
		preview(operations) {
			preview = applyTransaction(document, { operations });
			results = evaluate(preview, components);
		},
		transact: (name, operations) => commits.push({ name, operations }),
	}).nodes("move circle");

	gesture(groupMoveFields(participants, 40, 3), true);
	assert.equal(results.c.inputs.x, 60);
	assert.equal(results.c.inputs.y, 13);
	assert.equal(preview.nodes.c.data.x, 5);
	assert.equal(preview.nodes.n.data.value, 999);
	assert.equal(commits.length, 0);

	gesture(groupMoveFields(participants, 200, 5), false);
	assert.equal(commits.length, 1);
	const applied = applyWithInverse(document, commits[0].operations);
	assert.deepEqual(applied.document.nodes.s.data, { value: 100, max: 100 });
	assert.deepEqual(applied.document.nodes.c.data, { x: 5, y: 15 });
	assert.deepEqual(applyTransaction(applied.document, { operations: applied.inverse }), document);
});

test("the winning live wire alone can be edited; conflicting requests to the same field are not written", () => {
	const document = sketch();
	document.edges.value.handlesMuted = false;
	document.nodes.n = node("number", { value: 30 });
	document.edges.last = wire("n", "value", "c", "x");
	let results = evaluate(document, components);
	assert.equal(results.c.inputs.x, 30);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 50 } }), {});

	document.edges.last.handlesMuted = false;
	document.edges.y = wire("n", "value", "c", "y", { handlesMuted: false });
	results = evaluate(document, components);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 50, y: 50 } }), { n: { value: 50 } });
	assert.deepEqual(routeHandleEdits(results, { c: { x: 50, y: 55 } }), {});

	document.edges.last.muted = true;
	results = evaluate(document, components);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 50 } }), { s: { value: 50 } });
});

test("Dimension keeps its graphical Handle and can write fields or pass edits further upstream", () => {
	const document = sketch();
	document.nodes.d = node("dimension", { x: 30, width: 60 });
	document.edges.value = wire("d", "x", "c", "x", { handlesMuted: false });
	document.edges.radius = wire("d", "width", "c", "radius", { handlesMuted: false });
	document.edges.guide = wire("d", "marks", "f", "marks");
	let results = evaluate(document, components);
	assert.deepEqual(framePlacements(results.f).map(({ node }) => node), ["c", "d"]);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 42, radius: 80 } }), { d: { x: 42, width: 80 } });
	document.edges.upstream = wire("s", "value", "d", "x", { handlesMuted: false });
	results = evaluate(document, components);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 42, radius: 80 } }), { s: { value: 42 }, d: { width: 80 } });
});

test("Map inverts its output with ranges held fixed, including reversed and clamped ranges", () => {
	const document = sketch();
	document.nodes.m = node("map", { fromMin: 0, fromMax: 100, toMin: 800, toMax: 0, clamp: "yes" });
	document.edges.value = wire("m", "value", "c", "x", { handlesMuted: false });
	document.edges.upstream = wire("s", "value", "m", "value", { handlesMuted: false });
	let results = evaluate(document, components);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 400 } }), { s: { value: 50 } });
	assert.deepEqual(routeHandleEdits(results, { c: { x: 900 } }), { s: { value: 0 } });
	document.nodes.m.data.toMax = 800;
	results = evaluate(document, components);
	assert.deepEqual(blockedHandleInputs(results, "c"), ["x"]);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 400 } }), {});
});

test("2D Slider merges coordinates into one point write and respects axis overrides", () => {
	const document = sketch();
	document.nodes.p = node("slider2D", { x: 15, y: 25, xMax: 100, yMax: 90 });
	document.edges.value = wire("p", "x", "c", "x", { handlesMuted: false });
	document.edges.y = wire("p", "y", "c", "y", { handlesMuted: false });
	let results = evaluate(document, components);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 80, y: 95 } }), { p: { point: { x: 80, y: 90 } } });
	assert.deepEqual(routeHandleEdits(results, { c: { x: 80 } }), { p: { point: { x: 80, y: 25 } } });
	const preview = { ...document, nodes: { ...document.nodes, p: node("slider2D", { ...document.nodes.p.data, point: { x: 80, y: 90 } }) } };
	assert.deepEqual(routeHandleEdits(evaluate(preview, components), { c: { y: 50 } }, document), { p: { point: { x: 15, y: 50 } } });

	document.edges.override = wire("s", "value", "p", "x");
	results = evaluate(document, components);
	assert.deepEqual(blockedHandleInputs(results, "c"), ["x"]);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 80, y: 50 } }), { p: { point: { x: 15, y: 50 } } });
	document.edges.override.handlesMuted = false;
	results = evaluate(document, components);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 80, y: 50 } }), { s: { value: 80 }, p: { point: { x: 15, y: 50 } } });
});

test("wired text edits String or raw Markdown without touching the Text node's local text or runs", () => {
	const data = { text: "local", runs: [{ text: "local", weight: 700 }] };
	const document = {
		nodes: { m: node("markdown", { text: "**hello**" }), s: node("string"), t: node("text", data) },
		edges: { value: wire("s", "value", "t", "text", { handlesMuted: false }) },
	};
	let results = evaluate(document, components);
	assert.deepEqual(routeHandleEdits(results, { t: { text: "next" } }), { s: { value: "next" } });

	document.edges.upstream = wire("m", "text", "s", "value", { handlesMuted: false });
	results = evaluate(document, components);
	assert.equal(results.t.outputs.marks[0].text, "**hello**");
	assert.equal(results.t.outputs.marks[0].runs, undefined);
	assert.deepEqual(blockedHandleInputs(results, "t"), []);
	let next;
	const edit = editGesture({
		document: () => document,
		route: (edits, base) => routeHandleEdits(results, edits, base),
		preview: () => {},
		transact: (name, operations) => { next = applyTransaction(document, { name, operations }); },
	}).node("t");
	edit({ text: "# next" });
	assert.deepEqual(next.nodes.t.data, data);
	assert.equal(next.nodes.m.data.text, "# next");
	assert.equal(evaluate(next, components).t.outputs.marks[0].text, "# next");
});

const animation = () => {
	const document = sketch();
	const keys = [{ t: 0, value: 0, ease: "ease-in" }, { t: 2, value: 100, ease: "linear" }];
	document.nodes.k = node("keyframes", { duration: 2, after: "loop", tracks: [
		{ name: "x", keys }, { name: "y", keys }, { name: "handle", keys },
	] });
	document.edges.value = wire("k", "x", "c", "x", { handlesMuted: false });
	document.edges.y = wire("k", "y", "c", "y", { handlesMuted: false });
	return document;
};

test("a drag inserts keys at the paused playhead and commits both tracks once at their pinned time", () => {
	const document = animation();
	let results = evaluate(document, components, { time: 3 });
	assert.equal(results.c.inputs.x, 12.5);
	assert.equal(results.k.outputs.handle, 12.5, "the Handle must not use up a named output");
	assert.deepEqual(routeHandleEdits(results, { c: { x: 12.5, y: 12.5 } }), {}, "an unchanged axis does not add a key");
	assert.deepEqual(blockedHandleInputs(results, "c", { playing: true }), ["x", "y"]);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 70 } }, document, { playing: true }), {});

	let committed;
	const edit = editGesture({
		document: () => document,
		route: (edits, base, timedHandles) => routeHandleEdits(results, edits, base, { timedHandles }),
		preview(operations) {
			const preview = applyTransaction(document, { operations });
			results = evaluate(preview, components, { time: 3 });
		},
		transact: (_name, operations) => { committed = applyWithInverse(document, operations); },
	}).nodes();
	edit({ c: { x: 45, y: 50 } }, true);
	assert.equal(results.c.inputs.x, 45);
	assert.equal(results.c.inputs.y, 50);

	// Seeking while the gesture is open must not move its destination to a second time.
	results = evaluate(document, components, { time: 3.5 });
	edit({ c: { x: 60, y: 65 } });
	const [{ keys: x }, { keys: y }, untouched] = committed.document.nodes.k.data.tracks;
	assert.deepEqual(x[1], { t: 1, value: 60, ease: "ease-in" });
	assert.deepEqual(y[1], { t: 1, value: 65, ease: "ease-in" });
	assert.equal(x.length, 3);
	assert.equal(y.length, 3);
	assert.deepEqual(untouched, document.nodes.k.data.tracks[2]);
	assert.deepEqual(applyTransaction(committed.document, { operations: committed.inverse }), document);
});

test("an exact key retains its easing and externally wired tracks remain read-only", () => {
	const document = animation();
	let results = evaluate(document, components);
	const edited = routeHandleEdits(results, { c: { x: 25 } });
	assert.deepEqual(edited.k.tracks[0].keys, [
		{ t: 0, value: 25, ease: "ease-in" }, { t: 2, value: 100, ease: "linear" },
	]);

	document.nodes.s.data.value = 1;
	document.edges.time = wire("s", "value", "k", "time");
	results = evaluate(document, components, { time: 0 });
	assert.deepEqual(routeHandleEdits(results, { c: { x: 25 } }).k.tracks[0].keys[1], { t: 1, value: 25, ease: "ease-in" });

	const maker = { schema: {}, inputs: {}, outputs: { tracks: { kind: "keyframes" } }, transform: () => ({ tracks: document.nodes.k.data.tracks }) };
	document.nodes.source = node("maker");
	document.edges.external = wire("source", "tracks", "k", "tracks", { handlesMuted: false });
	results = evaluate(document, { ...components, maker });
	assert.deepEqual(blockedHandleInputs(results, "c"), ["x", "y"]);
	assert.deepEqual(routeHandleEdits(results, { c: { x: 25 } }), {});
});
