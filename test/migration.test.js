// The one-time migration: old documents become Documents.

import { test } from "node:test";
import assert from "node:assert/strict";
import { migrate } from "../migration/convert.js";
import { evaluate } from "../core/evaluate.js";

const old = (nodes, edges = []) => ({ nodes, edges, nodeHash: {} });
const oldNode = (id, type, data = {}, more = {}) => ({
	id,
	type,
	x: 10,
	y: 20,
	width: 150,
	height: 50,
	color: "1",
	data,
	_data: {},
	...more,
});
const oldEdge = (id, fromNode, toNode) => ({ id, fromNode, fromSide: "right", toNode, toSide: "left" });

test("nodes are keyed by id with their component, place on the Board and node data; edges carry whole outputs", () => {
	const document = migrate(old([oldNode("a", "slider", { value: 3 }), oldNode("b", "circle", { radius: 5 })], [oldEdge("e1", "a", "b")]));

	assert.deepEqual(document, {
		nodes: {
			a: { component: "slider", x: 10, y: 20, width: 150, height: 50, data: { value: 3 } },
			b: { component: "circle", x: 10, y: 20, width: 150, height: 50, data: { radius: 5 } },
		},
		edges: { e1: { from: { node: "a" }, to: { node: "b" } } },
		variables: {},
		functions: {},
	});
});

test("_data merges into node data, winning over a stale copy in data", () => {
	const document = migrate(old([oldNode("n", "number", { value: 4, key: "value" }, { _data: { key: "width" } })]));

	assert.deepEqual(document.nodes.n.data, { value: 4, key: "width" });
});

test("evaluated values the old app wrote into node data are stripped, settings are kept", () => {
	const document = migrate(
		old([
			oldNode("collect", "mul", { value: [2, 3], start: 0.5 }),
			oldNode("any", "ObjectGet", { x: 140, value: 0, s: 1, st: 2 }, { _data: { key: "x" } }),
			oldNode("collects", "ObjectCollect", { value: [], draw: [["Circle", {}]] }),
			oldNode("call", "apply-function", { name: "task", x: 60, draw: [] }),
			oldNode("reader", "read-variable", { name: "colour", value: { value: { fill: "red" }, source: "w" } }),
		])
	);

	assert.deepEqual(document.nodes.collect.data, { start: 0.5 });
	assert.deepEqual(document.nodes.any.data, { key: "x" });
	assert.deepEqual(document.nodes.collects.data, {});
	assert.deepEqual(document.nodes.call.data, { name: "task" });
	assert.deepEqual(document.nodes.reader.data, { name: "colour" });
});

// The old canvases drew width × height pages turned landscape (height points wide), and that
// turned page is what the user saw and printed, so the Frame keeps it.
test("canvas, pdfCanvas and canvasCollector become Frames showing the page the old app drew", () => {
	const document = migrate(
		old([
			oldNode("c", "canvas", { draw: [["Circle", {}]], width: 504, height: 324 }),
			oldNode("p", "pdfCanvas", { draw: [] }),
			oldNode("s", "canvasCollector", { draw: [], width: 612, height: 792, index: 2 }),
		])
	);

	assert.deepEqual(document.nodes.c.data, { width: 324, height: 504, renderer: "canvas" });
	assert.deepEqual(document.nodes.p.data, { width: 792, height: 612, renderer: "svg" });
	assert.deepEqual(document.nodes.s.data, { width: 792, height: 612, renderer: "canvas", index: 2 });
	for (const id of ["c", "p", "s"]) assert.equal(document.nodes[id].component, "frame");
});

test("a create-function's compiled function becomes its name and subgraph: the nodes downstream of it, up to its return", () => {
	const document = migrate(
		old(
			[
				oldNode("def", "create-function", { name: "task" }),
				oldNode("text", "text", { text: "hi" }),
				oldNode("group", "ObjectMerge"),
				oldNode("ret", "return", { draw: ["Group", {}] }),
				oldNode("after", "canvas"),
				oldNode("outside", "slider"),
				oldNode("call", "apply-function", { name: "task" }),
			],
			[
				oldEdge("e1", "def", "text"),
				oldEdge("e2", "text", "group"),
				oldEdge("e3", "def", "group"),
				oldEdge("e4", "group", "ret"),
				oldEdge("e5", "ret", "after"),
				oldEdge("e6", "outside", "call"),
			]
		)
	);

	assert.deepEqual(document.functions, { task: { entry: "def", nodes: ["text", "group", "ret"], return: "ret" } });
	assert.deepEqual(document.nodes.def.data, { name: "task" });
});

test("lineEditor and physariumCanvas nodes migrate as nodes of missing components, errored alone", () => {
	const points = [
		{ x: 0, y: 0 },
		{ x: 10, y: 10 },
	];
	const document = migrate(
		old(
			[
				oldNode("l", "lineEditor", { points }),
				oldNode("p", "physariumCanvas", { x: 0, y: 0, draw: [["Text", {}]] }),
				oldNode("s", "slider", { value: 1 }),
			],
			[oldEdge("e", "l", "p")]
		)
	);
	const slider = {
		id: "slider",
		schema: { value: { default: 0 } },
		inputs: {},
		outputs: {},
		transform: (_inputs, data) => ({ value: data.value }),
	};

	const results = evaluate(document, { slider });

	assert.deepEqual(document.nodes.l, { component: "lineEditor", x: 10, y: 20, width: 150, height: 50, data: { points } });
	assert.deepEqual(document.nodes.p.data, { x: 0, y: 0 });
	assert.ok(results.l.error && results.p.error);
	assert.deepEqual(results.s.outputs, { value: 1 });
});

test("migration keeps unwired function argument defaults while stripping values supplied by edges", () => {
	const components = {
		Object: { schema: {}, inputs: {}, transform: (_, data) => ({ [data.key]: data.value }) },
		"apply-function": { schema: {}, inputs: "ANY", transform: () => ({}) },
	};
	const document = migrate(
		old(
			[
				oldNode("entry", "create-function", { name: "layout" }),
				oldNode("body", "ObjectGet", { key: "body" }),
				oldNode("heading", "Object", { key: "heading", value: "live" }),
				oldNode("call", "apply-function", { name: "layout", heading: "stale", body: "authored fallback" }),
			],
			[oldEdge("feed", "heading", "call"), oldEdge("body-feed", "entry", "body")]
		),
		{ components }
	);
	assert.deepEqual(document.nodes.call.data, { name: "layout", body: "authored fallback" });
});
