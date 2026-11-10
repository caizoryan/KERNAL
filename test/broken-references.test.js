import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, createEvaluator, brokenReferences } from "../core/evaluate.js";
import { removeNodes, renameNode } from "../core/edits.js";
import { applyTransaction, applyWithInverse } from "./support/frozen-operations.js";
import { focusSet } from "../core/focus.js";
import { inspect } from "../core/inspector.js";
import * as number from "../components/number/number.js";
import * as circle from "../components/circle/circle.js";

const components = { number, circle };
const run = (document) => evaluate(document, components, { time: 0 });

// Number r feeds circle c's radius over a Reference; c's own radius is 7.
const sketch = () => ({
	nodes: {
		r: { component: "number", x: 0, y: 0, data: { value: 30 } },
		c: { component: "circle", x: 0, y: 0, data: { radius: 7 } },
	},
	edges: { e1: { from: { node: "r", output: "value" }, to: { node: "c", input: "radius" }, reference: true } },
	variables: {},
	functions: {},
});
const radius = (results) => results.c.outputs.marks[0].radius;
const withoutR = () => structuredClone(applyTransaction(sketch(), removeNodes(sketch(), ["r"]))); // a copy: tests edit it

test("a Reference to a node that doesn't exist falls back to node data and is reported as missing", () => {
	const results = run(withoutR());
	assert.equal(radius(results), 7);
	assert.ok(!results.c.wired.includes("radius"));
	assert.deepEqual(results.c.broken, [{ edge: "e1", input: "radius", reason: "missing" }]);
});

test("a live Reference reports nothing broken", () => {
	assert.equal(run(sketch()).c.broken, undefined);
});

test("a Reference whose source output kind doesn't match the input is ignored and reported as kind", () => {
	const document = sketch();
	document.edges.e1.to.input = "fill"; // a number into a colour
	const results = run(document);
	assert.ok(!results.c.wired.includes("fill"));
	assert.deepEqual(results.c.broken, [{ edge: "e1", input: "fill", reason: "kind" }]);
});

test("a Reference to an output the source doesn't declare is missing", () => {
	const document = sketch();
	document.edges.e1.from.output = "nope";
	assert.deepEqual(run(document).c.broken, [{ edge: "e1", input: "radius", reason: "missing" }]);
});

test("a muted Reference isn't reported broken", () => {
	const document = withoutR();
	document.edges.e1.muted = true;
	assert.equal(run(document).c.broken, undefined);
});

test("removeNodes keeps References from the removed node, and drops edges into it and its drawn edges", () => {
	const document = sketch();
	document.nodes.f = { component: "number", x: 0, y: 0, data: {} };
	document.edges.into = { from: { node: "f", output: "value" }, to: { node: "r", input: "value" } };
	document.edges.refInto = { from: { node: "f", output: "value" }, to: { node: "r", input: "value" }, reference: true };
	document.edges.out = { from: { node: "r", output: "value" }, to: { node: "c", input: "x" } };
	const after = applyTransaction(document, removeNodes(document, ["r"]));
	assert.deepEqual(Object.keys(after.edges), ["e1"]);
});

test("undoing the delete makes the References live again", () => {
	const document = sketch();
	const { document: deleted, inverse } = applyWithInverse(document, removeNodes(document, ["r"]).operations);
	assert.equal(radius(run(deleted)), 7);
	assert.equal(radius(run(applyWithInverse(deleted, inverse).document)), 30);
});

test("renaming another node to the missing name makes the Reference live", () => {
	const document = withoutR();
	document.nodes.other = { component: "number", x: 0, y: 0, data: { value: 12 } };
	assert.equal(radius(run(document)), 7);
	const results = run(applyTransaction(document, renameNode(document, "other", "r")));
	assert.equal(radius(results), 12);
	assert.equal(results.c.broken, undefined);
});

test("the incremental evaluator follows a Reference going broken and coming back", () => {
	const seen = [];
	const evaluator = createEvaluator(components, { schedule: (tick) => tick(), onResults: (results) => seen.push(results) });
	const document = sketch();
	const { document: deleted, inverse } = applyWithInverse(document, removeNodes(document, ["r"]).operations);
	evaluator.update(document);
	evaluator.update(deleted);
	evaluator.update(applyWithInverse(deleted, inverse).document);
	assert.deepEqual(seen.map(radius), [30, 7, 30]);
	assert.equal(seen[1].c.broken[0].reason, "missing");
});

test("Focus ignores a broken Reference", () => {
	assert.deepEqual([...focusSet(withoutR(), ["c"], 2)], ["c"]);
});

test("the Inspector shows a broken Reference's source, reason and edge beside the input's own value", () => {
	const document = withoutR();
	const row = inspect(document, components, ["c"], run(document)).find((entry) => entry.name === "radius").rows[0];
	assert.deepEqual(row, { value: 7, nodes: ["c"], wired: false, source: "@r.value", reference: true, edges: ["e1"], broken: "missing" });
});

// A Reference from a Variable: `size` is written by w, fed by number s; c's radius is 7.
const withVariables = { ...components, "create-variable": await import("../components/create-variable.js") };
const colourSource = { id: "swatch", schema: {}, inputs: {}, outputs: { colour: { kind: "colour" } }, transform: () => ({ colour: "#ff0000" }) };
const variableSketch = () => ({
	nodes: {
		s: { component: "number", x: 0, y: 0, data: { value: 30 } },
		w: { component: "create-variable", x: 0, y: 0, data: { name: "size" } },
		c: { component: "circle", x: 0, y: 0, data: { radius: 7 } },
	},
	edges: {
		e1: { from: { node: "s", output: "value" }, to: { node: "w", input: "value" } },
		e2: { from: { variable: "size" }, to: { node: "c", input: "radius" }, reference: true },
	},
	variables: {},
	functions: {},
});
const runVariables = (document, extra = {}) => evaluate(document, { ...withVariables, ...extra }, { time: 0 });

test("a Reference from a Variable nothing writes is missing, and live once a writer of that name exists", () => {
	const document = variableSketch();
	delete document.nodes.w;
	delete document.edges.e1;
	const results = runVariables(document);
	assert.equal(radius(results), 7);
	assert.deepEqual(results.c.broken, [{ edge: "e2", input: "radius", reason: "missing" }]);
	assert.equal(brokenReferences(document, withVariables).length, 1);
	document.nodes.w = variableSketch().nodes.w;
	document.edges.e1 = variableSketch().edges.e1;
	assert.equal(radius(runVariables(document)), 30);
	assert.equal(runVariables(document).c.broken, undefined);
});

test("a Reference from a Variable whose writer is fed another kind is ignored and reported as kind", () => {
	const document = variableSketch();
	document.nodes.s = { component: "swatch", x: 0, y: 0, data: {} };
	document.edges.e1.from.output = "colour";
	const results = runVariables(document, { swatch: colourSource });
	assert.equal(radius(results), 7);
	assert.ok(!results.c.wired.includes("radius"));
	assert.deepEqual(results.c.broken, [{ edge: "e2", input: "radius", reason: "kind" }]);
});

test("a Reference from a Variable whose writer is fed by nothing stays live", () => {
	const document = variableSketch();
	delete document.edges.e1;
	assert.equal(runVariables(document).c.broken, undefined);
});

test("the incremental evaluator follows a Variable Reference going missing, mismatched and live", () => {
	const seen = [];
	const catalog = { ...withVariables, swatch: colourSource };
	const evaluator = createEvaluator(catalog, { schedule: (tick) => tick(), onResults: (results) => seen.push(results) });
	const live = variableSketch();
	const noWriter = variableSketch();
	delete noWriter.nodes.w;
	delete noWriter.edges.e1;
	const mismatched = variableSketch();
	mismatched.nodes.s = { component: "swatch", x: 0, y: 0, data: {} };
	mismatched.edges.e1.from.output = "colour";
	for (const document of [live, noWriter, live, mismatched, live]) evaluator.update(document);
	assert.deepEqual(seen.map(radius), [30, 7, 30, 7, 30]);
	assert.deepEqual(seen.map((results) => results.c.broken?.[0].reason), [undefined, "missing", undefined, "kind", undefined]);
});

test("a Reference to an output of a component with no declared outputs is not judged missing", () => {
	const dynamic = { id: "dynamic", schema: {}, inputs: {}, outputs: {}, transform: () => ({ track: 12 }) };
	const document = sketch();
	document.nodes.r = { component: "dynamic", x: 0, y: 0, data: {} };
	document.edges.e1.from.output = "track";
	const results = evaluate(document, { ...components, dynamic }, { time: 0 });
	assert.equal(radius(results), 12);
	assert.equal(results.c.broken, undefined);
});
