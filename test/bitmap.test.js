// Bitmap marks (ADR 0009) and node-owned resources.

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, createEvaluator } from "../core/evaluate.js";
import { bitmapMark } from "../core/bitmap.js";
import { markBounds } from "../core/handles.js";
import { renderSVG } from "../app/renderers/svg.js";
import * as group from "../components/group.js";
import * as repeat from "../components/repeat.js";
import * as frame from "../components/frame/frame.js";
import * as shader from "../components/shader/shader.js";

const canvas = { width: 200, height: 100, toDataURL: () => "data:image/png;base64,AAAA" };
const graph = (nodes, edges = {}) => ({ nodes, edges, variables: {}, functions: {} });
const node = (component, data = {}) => ({ component, x: 0, y: 0, data });
const edge = (from, output, to, input) => ({ from: { node: from, output }, to: { node: to, input } });

test("a bitmap mark serialises to a descriptor, never to {}", () => {
	const mark = bitmapMark(canvas, { x: 10, y: 20, width: 100 });
	assert.deepEqual(JSON.parse(JSON.stringify([mark])), [
		{ type: "image", x: 10, y: 20, width: 100, height: 50, source: "bitmap", sourceWidth: 200, sourceHeight: 100 },
	]);
	assert.equal(JSON.parse(JSON.stringify(bitmapMark(canvas, { x: 0, y: 0, width: 100, height: 7 }))).height, 7);
	assert.ok(!Object.keys(mark).includes("toJSON"));
});

test("every bitmap mark is new, with a rising version, even for the same source", () => {
	const [a, b] = [bitmapMark(canvas, { x: 0, y: 0, width: 1 }), bitmapMark(canvas, { x: 0, y: 0, width: 1 })];
	assert.notEqual(a, b);
	assert.ok(b.version > a.version);
	assert.equal(a.source, b.source);
});

test("a source gives a mark its bounds at once, from its aspect ratio unless a height is given", () => {
	assert.deepEqual(markBounds(bitmapMark(canvas, { x: 10, y: 20, width: 100 })), { left: 10, top: 20, right: 110, bottom: 70 });
	assert.deepEqual(markBounds(bitmapMark(canvas, { x: 10, y: 20, width: 100, height: 10 })), { left: 10, top: 20, right: 110, bottom: 30 });
	const inGroup = { type: "group", x: 5, y: 5, marks: [bitmapMark(canvas, { x: 0, y: 0, width: 100 })] };
	assert.deepEqual(markBounds(inGroup), { left: 5, top: 5, right: 105, bottom: 55 });
});

test("the SVG renderer rasterises a source to a data URL", () => {
	const svg = renderSVG([bitmapMark(canvas, { x: 1, y: 2, width: 100 })], { width: 300, height: 200 });
	assert.match(svg, /<image href="data:image\/png;base64,AAAA" x="1" y="2" width="100" height="50"\/>/);
});

test("groups, repeats and Frames carry bitmap marks without cloning them", () => {
	const holder = { transform: () => ({ marks: [bitmapMark(canvas, { x: 0, y: 0, width: 10 })] }), schema: {}, inputs: {}, outputs: {} };
	const document = graph(
		{ b: node("bitmap"), g: node("group"), r: node("repeat", { count: 2 }), f: node("frame") },
		{ e1: edge("b", "marks", "g", "marks"), e2: edge("g", "marks", "r", "marks"), e3: edge("r", "marks", "f", "marks") }
	);
	const results = evaluate(document, { bitmap: holder, group, repeat, frame });
	const [first] = results.b.outputs.marks;
	assert.equal(results.g.outputs.marks[0].marks[0], first);
	assert.equal(results.f.outputs.marks[0].marks[0].marks[0], first);
	assert.equal(JSON.parse(JSON.stringify(results.f.outputs.marks))[0].marks[0].marks[0].source, "bitmap");
});

// ---- node-owned resources

const resourceful = (log) => ({
	id: "resourceful",
	schema: { n: { kind: "number", default: 0 } },
	inputs: {},
	outputs: {},
	transform: (_inputs, data, { resource }) => ({
		value: resource("thing", () => (log.push("create"), { n: log.length }), (thing) => log.push(`dispose ${thing.n}`)),
		n: data.n,
	}),
});

const live = (components, document) => {
	const evaluator = createEvaluator(components, { schedule: (run) => run() });
	evaluator.update(document);
	return evaluator;
};

test("a node's resource is created once and is the same across re-evaluations", () => {
	const log = [];
	const document = graph({ a: node("resourceful") });
	const evaluator = live({ resourceful: resourceful(log) }, document);
	const first = evaluator.results().a.outputs.value;
	evaluator.update(graph({ a: node("resourceful", { n: 1 }) }));
	assert.equal(evaluator.results().a.outputs.n, 1);
	assert.equal(evaluator.results().a.outputs.value, first);
	assert.deepEqual(log, ["create"]);
});

test("two nodes and two names keep separate resources", () => {
	const log = [];
	const component = resourceful(log);
	const results = evaluate(graph({ a: node("resourceful"), b: node("resourceful") }), { resourceful: component });
	assert.notEqual(results.a.outputs.value, results.b.outputs.value);
});

test("a resource is disposed when its node is removed, and made again if the node returns", () => {
	const log = [];
	const components = { resourceful: resourceful(log) };
	const evaluator = live(components, graph({ a: node("resourceful") }));
	evaluator.update(graph({}));
	assert.deepEqual(log, ["create", "dispose 1"]);
	evaluator.update(graph({ a: node("resourceful") }));
	assert.deepEqual(log, ["create", "dispose 1", "create"]);
});

test("a resource is disposed when its node's component changes", () => {
	const log = [];
	const other = { ...resourceful(log), id: "other", transform: () => ({}) };
	const evaluator = live({ resourceful: resourceful(log), other }, graph({ a: node("resourceful") }));
	evaluator.update(graph({ a: node("other") }));
	assert.deepEqual(log, ["create", "dispose 1"]);
});

test("reloading components and discarding the evaluator dispose every resource", () => {
	const log = [];
	const components = { resourceful: resourceful(log) };
	const evaluator = live(components, graph({ a: node("resourceful"), b: node("resourceful") }));
	evaluator.reload(components);
	assert.deepEqual(log.filter((entry) => entry.startsWith("dispose")).length, 2);
	evaluator.dispose();
	assert.equal(log.filter((entry) => entry.startsWith("dispose")).length, 4);
});

test("plain evaluate() has an ephemeral store and a throwing disposer never stops cleanup", () => {
	const log = [];
	assert.equal(evaluate(graph({ a: node("resourceful") }), { resourceful: resourceful(log) }).a.outputs.value.n, 1);
	const broken = { ...resourceful(log), transform: (_i, _d, { resource }) => (resource("x", () => 1, () => { throw new Error("boom"); }), resource("y", () => 2, () => log.push("y")), {}) };
	const evaluator = live({ broken }, graph({ a: node("broken") }));
	evaluator.update(graph({}));
	assert.ok(log.includes("y"));
});

// ---- the shader component off the browser

test("a shader node evaluates to no marks where there is no WebGL (server, tests)", () => {
	const document = graph({ s: node("shader") });
	const results = evaluate(document, { shader });
	assert.deepEqual(results.s.outputs, { marks: [] });
});

test("a transform's error can carry the outputs downstream keeps receiving", async () => {
	const { evaluate } = await import("../core/evaluate.js");
	const broken = {
		id: "broken",
		schema: {},
		inputs: {},
		outputs: { value: { kind: "number" } },
		transform: () => {
			throw Object.assign(new Error("nope"), { outputs: { value: 7 } });
		},
	};
	const echo = { id: "echo", schema: {}, inputs: { value: { kind: "number" } }, outputs: { value: { kind: "number" } }, transform: (inputs) => ({ value: inputs.value }) };
	const document = {
		nodes: { b: { component: "broken", data: {} }, e: { component: "echo", data: {} } },
		edges: { x: { from: { node: "b", output: "value" }, to: { node: "e", input: "value" } } },
	};
	const results = evaluate(document, { broken, echo });
	assert.equal(results.b.error, "nope");
	assert.equal(results.e.outputs.value, 7);
});
