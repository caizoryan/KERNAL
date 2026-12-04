import { test } from "node:test";
import assert from "node:assert/strict";
import "../../scripts/core-imports.js";
import { applyOperations, panView, viewWithDefaults } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";
import { commandList, DEFAULT_ARRANGEMENT, radialMenu, ringAt, commandFor, rankCommands } from "../../app/commands.js";
import * as radialGesture from "../../app/radial-geometry.js";
import { controlFor, inputSource, dataOperations, expressionTransaction, splitColour, joinColour } from "../../app/inspector/controls.js";
import { referenceItems } from "../../app/inspector/references.js";
import { inspect, groups, connections } from "../../app/inspector/model.js";
import { feeding, outline } from "../../app/outline-items.js";
import { inView, openingPan, centredPan } from "../../app/board/opening-view.js";
import { groupDocuments } from "../../app/document-groups.js";
import { chunksOf, snapPoints, stepSnap, scrubber } from "../../app/history-chunks.js";
import { createWheelBatcher, wheelZoomFactor } from "../../app/board/gestures.js";
import { sameLayout } from "../../app/board/layout.js";

const [{ createEffect, createMemo, createRoot, createSignal }, { STEPS, createClock, snap, advance }, { presenceColour, whoIsHere, otherSelections, otherCursors }, { outdatedCore }] = await Promise.all([
	import("solid-js"),
	import("../../app/clock.js"),
	import("../../app/presence.js"),
	import("../../app/update-offers.js"),
]);

test("the Radial Menu uses v1's 8-wedge compass arrangement, nested Rings, Selection and More", () => {
	const commands = commandList({ "core/circle": {}, "core/rect": {}, "core/frame": {}, "core/draw-line": {}, "core/item": {} }, { nodes: ["n1"], edges: [] });
	const root = radialMenu(commands);
	assert.equal(root.wedges.length, 8);
	assert.deepEqual(root.wedges.map((w) => w.label), ["Selection", "Marks", "frame", "Effects", "More", "Values", "Structure", "Modes"]);
	const selection = ringAt(DEFAULT_ARRANGEMENT, [0], commands);
	assert.ok(selection.wedges.some((w) => w.id === "delete") && selection.wedges.length <= 8);
	const marks = ringAt(DEFAULT_ARRANGEMENT, [1], commands);
	assert.equal(marks.wedges[0].id, "add:core/circle");
	const brush = ringAt(DEFAULT_ARRANGEMENT, [1, 7], commands);
	assert.equal(brush.label, "Brush");
	assert.equal(brush.wedges[0].id, "add:core/draw-line");
	const valuesText = ringAt(DEFAULT_ARRANGEMENT, [5, 6], commands);
	assert.ok(valuesText.wedges.some((w) => w.id === "add:core/item" && !w.dimmed));
});

test("radial gesture tracks dead zone, nested ring crossing, parent close, release, and click mode", () => {
	const ringOf = (path) => ringAt(DEFAULT_ARRANGEMENT, path, commandList({ "core/circle": {}, "core/draw-line": {} }));
	let state = radialGesture.start({ count: 8, childCount: (path) => ringOf(path)?.wedges.length ?? null });
	assert.equal(radialGesture.release(state).outcome, "click-mode");
	state = radialGesture.move(state, { x: 40, y: -40 }); // NE = Marks
	assert.equal(state.rings[0].wedge, 1);
	state = radialGesture.move(state, { x: 90, y: -90 }); // >= RING_RADIUS opens Marks ring
	assert.equal(state.rings.length, 2);
	state = radialGesture.move(state, { x: 0, y: 0 }); // back into parent dead zone closes child
	assert.equal(state.rings.length, 1);
	const picked = radialGesture.click(radialGesture.start({ count: 8, childCount: (path) => ringOf(path)?.wedges.length ?? null }), { x: 50, y: 0 });
	assert.equal(picked.outcome, "run");
	assert.deepEqual(picked.path, [2]); // E = frame
});

test("wedges sit clockwise from the top, evenly round the ring", async () => {
	const { wedgeCentre } = await import("../../app/radial-geometry.js");
	const at = wedgeCentre(1, 4, 100);
	assert.deepEqual([Math.round(at.x) + 0, Math.round(at.y) + 0], [100, 0]);
	assert.deepEqual(Object.values(wedgeCentre(0, 8, 69)).map((n) => Math.round(n) + 0), [0, -69]);
});

test("the command bar lists an Add command per component; shortcuts match modifiers exactly", () => {
	const commands = commandList({ "core/rect": {}, "core/frame": {} });
	assert.deepEqual(commands.filter((c) => c.group === "Add").map((c) => c.label), ["Add frame", "Add rect"]);
	const press = (key, extra = {}) => commandFor(commands, { key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...extra })?.id;
	assert.equal(press("z", { metaKey: true }), "undo");
	assert.equal(press("z"), undefined);
	assert.equal(press("G", { ctrlKey: true, shiftKey: true }), "pull-out");
	assert.equal(press("g", { ctrlKey: true }), "group");
	assert.equal(press("Z", { metaKey: true, shiftKey: true }), "redo");
	assert.equal(press("Delete"), "delete");
	assert.equal(press("w"), "wires");
});

test("a schema field gets its Control from its kind and bounds", () => {
	assert.equal(controlFor({ kind: "number" }), "number");
	assert.equal(controlFor({ kind: "number", min: 0, max: 1 }), "slider");
	assert.equal(controlFor({ kind: "number", min: 0 }), "number");
	assert.equal(controlFor({ kind: "colour" }), "colour");
	assert.equal(controlFor({ kind: "string" }), "text");
	assert.equal(controlFor({ kind: "string", options: ["a", "b"] }), "select");
	assert.equal(controlFor({ kind: "boolean" }), "switch");
	assert.equal(controlFor({ kind: "marks" }), "wire");
});

const doc = deepFreeze({
	nodes: { n: { component: "core/number", x: 0, y: 0, data: { value: 3 } }, r: { component: "core/rect", x: 0, y: 0, data: { width: 10 } } },
	edges: { e1: { from: { expression: "@n.value *" }, to: { node: "r", input: "width" }, order: "V" }, e2: { from: { node: "n", output: "value" }, to: { node: "r", input: "x" }, order: "V" } },
});

test("an input is data, a Wire, or an Expression whose syntax error or broken reason is carried", () => {
	assert.deepEqual(inputSource(doc, "r", "height"), { mode: "data" });
	assert.equal(inputSource(doc, "r", "x").mode, "wire");
	assert.match(inputSource(doc, "r", "width").error, /./); // the dangling * does not parse
	const fine = deepFreeze({ ...doc, edges: { e1: { from: { expression: "@n.value + 1" }, to: { node: "r", input: "width" } } } });
	assert.equal(inputSource(fine, "r", "width", [{ edge: "e1", reason: "missing", message: "no node" }]).error, "no node");
	assert.equal(inputSource(fine, "r", "width").error, null);
});

test("field edits: data sets or inserts; an Expression replaces the input's edges; empty text returns it to data", () => {
	assert.deepEqual(dataOperations(doc, "r", "width", 20), [{ type: "set", path: ["nodes", "r", "data", "width"], value: 20 }]);
	assert.deepEqual(dataOperations(doc, "r", "height", 20), [{ type: "insert", path: ["nodes", "r", "data", "height"], value: 20 }]);
	const made = applyOperations(doc, expressionTransaction(doc, "r", "height", "=@n.value * 2", () => "edge-new").operations).document;
	assert.deepEqual(made.edges["edge-new"].from, { expression: "@n.value * 2" });
	const cleared = applyOperations(doc, expressionTransaction(doc, "r", "width", "  ").operations).document;
	assert.deepEqual(Object.keys(cleared.edges), ["e2"]);
});

test("@ lists node outputs and # lists node fields, never the node being edited", () => {
	const components = { "core/number": { schema: { value: { kind: "number" } }, outputs: { value: { kind: "number" } } }, "core/rect": { schema: { x: {}, width: {} }, outputs: { marks: {} } } };
	assert.deepEqual(referenceItems(doc, components, "@", "r").map((i) => i.value), ["n.value"]);
	assert.deepEqual(referenceItems(doc, components, "@").map((i) => i.value), ["n.value", "r.marks"]);
	assert.deepEqual(referenceItems(doc, components, "#", "n").map((i) => i.value), ["r.x", "r.width"]);
	assert.equal(referenceItems({ nodes: { "my node": { component: "core/number" } } }, components, "@")[0].label, '"my node".value'); // quoted as an Expression needs
});

test("a colour splits into hex and opacity for the Inspector and joins back", () => {
	assert.deepEqual(splitColour("#d46883"), { hex: "D46883", alpha: 100 });
	assert.deepEqual(splitColour("#d4688380"), { hex: "D46883", alpha: 50 });
	assert.deepEqual(splitColour("tomato"), { hex: "tomato", alpha: 100 });
	assert.equal(joinColour("D46883", 100), "#d46883");
	assert.equal(joinColour("#D46883", 50), "#d4688380");
	assert.equal(joinColour("nope", 50), "nope");
});

test("the Outline traces upstream Wires, Expressions and Function bodies feeding a Frame, grouped and sorted", () => {
	const d = {
		nodes: {
			f: { component: "core/frame" },
			r: { component: "core/rect" },
			n: { component: "core/number" },
			unused: { component: "core/number" },
			fn: { component: "core/create-function", data: { name: "make" } },
			body: { component: "core/circle" },
			ret: { component: "core/return" },
			call: { component: "core/apply-function", data: { name: "make" } },
		},
		edges: {
			e1: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" } },
			e2: { from: { expression: "@n.value + 1" }, to: { node: "r", input: "width" } },
			e3: { from: { node: "call", output: "marks" }, to: { node: "f", input: "marks" } },
			e4: { from: { node: "fn", output: "arg" }, to: { node: "body", input: "x" } },
			e5: { from: { node: "body", output: "marks" }, to: { node: "ret", input: "marks" } },
		},
	};
	const components = {
		"core/frame": { schema: { width: { kind: "number" } } },
		"core/rect": { schema: { x: { kind: "number" }, width: { kind: "number" } } },
		"core/number": { schema: { value: { kind: "number" } } },
		"core/circle": { schema: { x: { kind: "number" } } },
		"core/create-function": { relation: "function-entry", schema: { name: { kind: "string" } } },
		"core/return": { relation: "function-return", schema: {} },
		"core/apply-function": { relation: "function-call", schema: { name: { kind: "string" } } },
	};
	const steps = feeding(d, components, "f");
	assert.equal(steps.has("unused"), false);
	assert.equal(steps.get("f"), 0);
	assert.equal(steps.get("n"), 2);
	assert.ok(steps.has("body") && steps.has("fn"));
	const bySteps = outline(d, components, "f", { groupBy: "steps", sortBy: "steps" });
	assert.equal(bySteps[0].label, "the Frame");
	assert.equal(bySteps[1].label, "1 step away");
});

test("the command bar ranks Adds above actions, an exact component name first, and reads 'add' as asking for Adds", () => {
	const commands = commandList({ "core/rect": {}, "core/frame": {}, "core/group": {}, "core/keyframes": {} });
	const labels = (query) => rankCommands(commands, query).map((c) => c.label);
	assert.deepEqual(labels("rect"), ["Add rect"]);
	assert.deepEqual(labels("fr").slice(0, 4), ["Add frame", "Add keyframes", "Frames only", "Spotlight the selected Frame"]);
	assert.deepEqual(labels("add group"), ["Add group"]);
	assert.deepEqual(labels("undo"), ["Undo"]);
	assert.equal(rankCommands(commands, "").at(0).kind, "Add");
});

test("Inspector model merges multi-node fields, normalizes group case, and orders collecting connections", () => {
	const d = {
		nodes: {
			a: { component: "core/rect", data: { x: 10, width: 50 } },
			b: { component: "core/rect", data: { x: 10, width: 80 } },
			f: { component: "core/frame", data: {} },
		},
		edges: {
			e2: { from: { node: "b", output: "marks" }, to: { node: "f", input: "marks" }, order: "b" },
			e1: { from: { node: "a", output: "marks" }, to: { node: "f", input: "marks" }, order: "a" },
		},
	};
	const components = {
		"core/rect": { schema: { x: { kind: "number", default: 0, group: "Transform" }, width: { kind: "number", default: 100, group: "transform" } } },
		"core/frame": { inputs: { marks: { kind: "marks", collect: true } }, schema: {} },
	};
	const entries = inspect(d, components, ["a", "b"]);
	const xEntry = entries.find((e) => e.name === "x");
	const wEntry = entries.find((e) => e.name === "width");
	assert.equal(xEntry.group, "transform");
	assert.equal(wEntry.group, "transform");
	assert.equal(xEntry.rows.length, 1);
	assert.deepEqual(xEntry.rows[0].nodes, ["a", "b"]);
	assert.equal(wEntry.rows.length, 2);
	assert.equal(groups(entries).length, 1);
	const conns = connections(d, components, ["f"]);
	assert.deepEqual(conns[0].edges.map((e) => e.id), ["e1", "e2"]);
});

test("Opening View pans to last node when off-screen, Clock steps in frames, and Presence tracks collaborators", () => {
	const d = { nodes: { a: { x: 1000, y: 1000 }, b: { x: 2000, y: 2000 } } };
	const view = { pan: { x: 0, y: 0 }, zoom: 1 };
	const vp = { width: 800, height: 600 };
	assert.equal(inView(d.nodes.a, view, vp), false);
	assert.deepEqual(openingPan(d, view, vp), centredPan(d.nodes.b, view, vp));
	assert.equal(openingPan(d, { pan: { x: -1000, y: -1000 }, zoom: 1 }, vp), null);
	assert.deepEqual(STEPS, ["seconds", "frames"]);
	assert.equal(snap(1 / 24 + 0.001, 24), 1 / 24);
	assert.deepEqual(advance({ time: 0, owed: 0.02 }, 0.03, "frames", 24), { time: 1 / 24, owed: 0.05 - 1 / 24 });
	assert.equal(presenceColour("alice"), presenceColour("alice"));
	assert.deepEqual(whoIsHere([{ name: "bob" }, { name: "alice" }, { name: "bob" }], "alice"), ["bob"]);
	assert.equal(otherSelections([{ account: "2", name: "bob", selection: { nodes: ["r1"], edges: [] } }], "alice").length, 1);
	assert.deepEqual(otherCursors({ v1: { name: "alice", at: { x: 1, y: 2 } }, v2: { name: "bob", at: { x: 3, y: 4 } } }, { viewer: "v1", me: "alice" }), [{ viewer: "v2", name: "bob", at: { x: 3, y: 4 } }]);
});

test("groupDocuments nests branches under visible parents and breaks cycles", () => {
	const grouped = groupDocuments([
		{ id: "root", name: "Root" },
		{ id: "b1", name: "Branch 1", branched_from: JSON.stringify({ branchedFrom: { document: "root" } }) },
		{ id: "b2", name: "Nested", branchedFrom: { document: "b1" } },
		{ id: "orphan", name: "Orphan", branched_from: JSON.stringify({ branchedFrom: { document: "missing" } }) },
		{ id: "c1", name: "Cycle A", branchedFrom: { document: "c2" } },
		{ id: "c2", name: "Cycle B", branchedFrom: { document: "c1" } },
	]);
	assert.deepEqual(grouped.map((g) => g.entry.id), ["root", "orphan", "c1", "c2"]);
	assert.equal(grouped[0].children[0].entry.id, "b1");
	assert.equal(grouped[0].children[0].children[0].entry.id, "b2");
});

test("history chunks, snap points, dual-speed scrubber, and outdatedCore offers", () => {
	const chunks = chunksOf([
		{ author: "tab-1", time: 1_000, name: "one" },
		{ author: "tab-2", time: 5_000, name: "two" },
		{ author: "tab-1", time: 900_000, name: "three" },
	]);
	assert.equal(chunks.length, 2);
	assert.deepEqual(chunks[0].authors, ["tab-1", "tab-2"]);
	assert.equal(chunks[0].first, 1);
	assert.equal(chunks[0].last, 2);
	const pts = snapPoints(chunks);
	assert.deepEqual(pts, [0, 1, 2, 3]);
	assert.equal(stepSnap(pts, 2, -1), 1);
	assert.equal(stepSnap(pts, 2, 1), 3);
	const drag = scrubber({ width: 100, live: 100, points: [0, 20, 80, 100] });
	assert.equal(drag.press(21, 0), 20);
	assert.equal(drag.move(27, 100), 21);
	assert.deepEqual(
		outdatedCore({ "core/keyframes": "old", "core/circle": "same", "alice/box": "v1" }, { "core/keyframes": { version: "new" }, "core/circle": { version: "same" } }),
		[{ component: "core/keyframes", from: "old", to: "new" }],
	);
});

test("createClock starts paused, stays paused after pause(), and play() does not subscribe to playing", () => {
	const testClock = createClock({ frame: () => {} });
	assert.equal(testClock.playing(), false);
	let runs = 0;
	const dispose = createRoot((stop) => {
		createEffect(() => {
			runs++;
			testClock.play();
		});
		return stop;
	});
	assert.equal(testClock.playing(), true);
	assert.equal(runs, 1);
	testClock.pause();
	assert.equal(testClock.playing(), false);
	assert.equal(runs, 1);
	dispose();
});

test("panView preserves nested view references and does not trigger unrelated view memos", () => {
	const base = viewWithDefaults();
	const panned = viewWithDefaults(panView(base, { x: 120, y: -40 }));
	assert.equal(panned.filters, base.filters);
	assert.equal(panned.panels, base.panels);
	assert.equal(panned.outline, base.outline);
	assert.equal(panned.selection, base.selection);
	assert.equal(panned.nodes, base.nodes);

	let panRuns = 0;
	let filterRuns = 0;
	let panelRuns = 0;
	let outlineRuns = 0;
	let selectionRuns = 0;
	let nodeRuns = 0;
	let historyRuns = 0;
	let setRaw;
	const dispose = createRoot((stop) => {
		const [raw, set] = createSignal(base);
		setRaw = set;
		const view = createMemo(() => viewWithDefaults(raw()));
		const sameRec = (a, b) => a === b || (!!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => Object.is(a[k], b[k])));
		const pan = createMemo(() => view().pan, undefined, { equals: sameRec });
		const filters = createMemo(() => view().filters);
		const panels = createMemo(() => view().panels);
		const outline = createMemo(() => view().outline);
		const selection = createMemo(() => view().selection);
		const nodes = createMemo(() => view().nodes);
		const historyPosition = createMemo(() => view().historyPosition);
		createEffect(() => (panRuns++, pan()));
		createEffect(() => (filterRuns++, filters()));
		createEffect(() => (panelRuns++, panels()));
		createEffect(() => (outlineRuns++, outline()));
		createEffect(() => (selectionRuns++, selection()));
		createEffect(() => (nodeRuns++, nodes()));
		createEffect(() => (historyRuns++, historyPosition()));
		return stop;
	});
	setRaw(panView(base, { x: 24, y: 12 }));
	assert.equal(panRuns, 2);
	assert.equal(filterRuns, 1);
	assert.equal(panelRuns, 1);
	assert.equal(outlineRuns, 1);
	assert.equal(selectionRuns, 1);
	assert.equal(nodeRuns, 1);
	assert.equal(historyRuns, 1);
	dispose();
});

test("createWheelBatcher coalesces multiple wheel pan and pinch events into one flush per frame", () => {
	let scheduled = null;
	let cancelled = 0;
	const flushes = [];
	const batch = createWheelBatcher({
		onFlush: (entry) => flushes.push(entry),
		schedule: (fn) => ((scheduled = fn), 42),
		cancel: (id) => {
			if (id === 42) cancelled++;
			scheduled = null;
		},
	});
	batch.push({ deltaX: 12, deltaY: -8 });
	batch.push({ deltaX: 8, deltaY: 14 });
	batch.push({ deltaY: -6, zoom: true, clientX: 300, clientY: 200 });
	batch.push({ deltaY: -4, zoom: true, clientX: 310, clientY: 205 });
	assert.equal(flushes.length, 0);
	scheduled();
	assert.equal(flushes.length, 1);
	assert.deepEqual(flushes[0].dx, -20);
	assert.deepEqual(flushes[0].dy, -6);
	assert.equal(flushes[0].clientX, 310);
	assert.equal(flushes[0].clientY, 205);
	assert.ok(Math.abs(flushes[0].factor - wheelZoomFactor(-6) * wheelZoomFactor(-4)) < 1e-12);
	batch.push({ deltaX: 5, deltaY: 5 });
	batch.stop();
	assert.equal(cancelled, 1);
	assert.equal(flushes.length, 1);
});

test("sameLayout matches identical boxes/ports and detects geometry or port changes", () => {
	const make = (width = 180, kind = "number") => ({
		n1: { x: 10, y: 20, width, height: 90, displayHeight: 0, inputs: [{ name: "a", kind, x: 10, y: 40 }], outputs: [] },
	});
	assert.equal(sameLayout(make(), make()), true);
	assert.equal(sameLayout(make(180), make(220)), false);
	assert.equal(sameLayout(make(180, "number"), make(180, "marks")), false);
});
