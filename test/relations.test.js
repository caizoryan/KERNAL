// Seam 1: wireless values and reusable subgraphs behave like ordinary graph evaluation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, createEvaluator, functionPorts } from "../core/evaluate.js";
const node = (component, data = {}) => ({ component, data });
const edge = (from, to, port = "value") => ({ from: { node: from, output: port }, to: { node: to, input: port } });
const doc = (nodes, edges = {}, functions = {}) => ({ nodes, edges, functions, variables: {} });
const echo = { schema: {}, inputs: "ANY", transform: (inputs) => inputs };
const source = { schema: { value: { default: 1 } }, inputs: {}, transform: (_, data) => ({ value: data.value }) };
const kit = { source, echo };
for (const id of ["create-variable", "read-variable", "create-function", "apply-function", "return"])
	kit[id] = await import(`../components/${id}.js`);

test("variable readers receive the named writer in order, including incremental changes, renames and removal", () => {
	const ticks = [];
	const evaluator = createEvaluator(kit, { schedule: (tick) => ticks.push(tick) });
	let document = doc(
		{
			r: node("read-variable", { name: "size" }),
			end: node("echo"),
			w: node("create-variable", { name: "size" }),
			s: node("source", { value: 12 }),
		},
		{ e1: edge("s", "w"), e2: edge("r", "end") }
	);
	evaluator.update(document);
	ticks.shift()();
	assert.equal(evaluator.results().end.outputs.value, 12);
	document = structuredClone(document);
	document.nodes.s.data.value = 24;
	evaluator.update(document);
	ticks.shift()();
	assert.equal(evaluator.results().end.outputs.value, 24);
	document = structuredClone(document);
	document.nodes.w.data.name = "other";
	evaluator.update(document);
	ticks.shift()();
	assert.deepEqual(evaluator.results().end.outputs, {});
	document = structuredClone(document);
	document.nodes.r.data.name = "other";
	evaluator.update(document);
	ticks.shift()();
	assert.equal(evaluator.results().end.outputs.value, 24);
	document = structuredClone(document);
	delete document.nodes.w;
	evaluator.update(document);
	ticks.shift()();
	assert.deepEqual(evaluator.results().end.outputs, {});
});

test("a writer's one value reaches every reader of its name, and nothing else of the writer does", () => {
	const document = doc(
		{
			w: node("create-variable", { name: "size" }),
			s: node("source", { value: 12 }),
			r1: node("read-variable", { name: "size" }),
			r2: node("read-variable", { name: "size" }),
			a: node("echo"),
			b: node("echo"),
		},
		{ e1: edge("s", "w"), e2: edge("r1", "a"), e3: edge("r2", "b") }
	);
	const results = evaluate(document, kit);
	assert.deepEqual(results.a.outputs, { value: 12 });
	assert.deepEqual(results.b.outputs, { value: 12 });
	assert.deepEqual(results.w.wired, ["value"]);
	assert.deepEqual(Object.keys(kit["create-variable"].inputs), ["value"]);
	assert.deepEqual(Object.keys(kit["read-variable"].outputs), ["value"]);
});

test("a writer ignores an edge into any input other than value", () => {
	const document = doc(
		{ w: node("create-variable", { name: "size" }), s: node("source", { value: 12 }), r: node("read-variable", { name: "size" }), end: node("echo") },
		{ e1: edge("s", "w", "value"), e2: { from: { node: "s", output: "value" }, to: { node: "w", input: "colour" } }, e3: edge("r", "end") }
	);
	const results = evaluate(document, kit);
	assert.deepEqual(results.end.outputs, { value: 12 });
	assert.deepEqual(results.w.wired, ["value"]);
});

test("wireless cycles error only their members and leave downstream defaults usable", () => {
	const document = doc(
		{ w: node("create-variable", { name: "loop" }), r: node("read-variable", { name: "loop" }), end: node("source", { value: 8 }) },
		{ e1: edge("r", "w"), e2: edge("r", "end") }
	);
	const results = evaluate(document, kit);
	assert.match(results.w.error, /cycle/);
	assert.match(results.r.error, /cycle/);
	assert.deepEqual(results.end.outputs, { value: 8 });
});

const double = { schema: { value: { default: 0 } }, inputs: { value: {} }, transform: ({ value }) => ({ value: value * 2 }) };
const functionDocument = () =>
	doc(
		{
			entry: node("create-function", { name: "double", args: ["value"] }),
			body: node("double"),
			ret: node("return"),
			a: node("source", { value: 3 }),
			b: node("source", { value: 7 }),
			callA: node("apply-function", { name: "double" }),
			callB: node("apply-function", { name: "double" }),
		},
		{ e1: edge("entry", "body"), e2: edge("body", "ret"), e3: edge("a", "callA"), e4: edge("b", "callB") },
		{ double: { entry: "entry", nodes: ["body", "ret"], return: "ret" } }
	);

test("a serialized function runs its subgraph separately for every call without writing derived values", () => {
	const document = JSON.parse(JSON.stringify(functionDocument()));
	const before = structuredClone(document);
	const results = evaluate(document, { ...kit, double });
	assert.equal(results.callA.outputs.value, 6);
	assert.equal(results.callB.outputs.value, 14);
	assert.deepEqual(document, before);
});

test("editing a function body invalidates its callers and their downstream nodes", () => {
	const ticks = [];
	const evaluator = createEvaluator({ ...kit, double }, { schedule: (tick) => ticks.push(tick) });
	const document = functionDocument();
	document.nodes.end = node("echo");
	document.edges.e5 = edge("callA", "end");
	evaluator.update(document);
	ticks.shift()();
	assert.equal(evaluator.results().end.outputs.value, 6);
	const next = structuredClone(document);
	next.nodes.body.component = "echo";
	evaluator.update(next);
	ticks.shift()();
	assert.equal(evaluator.results().end.outputs.value, 3);
});

test("recursive function calls produce a cycle error, without affecting unrelated nodes", () => {
	const document = functionDocument();
	document.nodes.body = node("apply-function", { name: "double" });
	const results = evaluate(document, kit);
	assert.match(results.callA.error, /cycle/);
	assert.match(results.callB.error, /cycle/);
	assert.equal(results.a.outputs.value, 3);
});

test("a function can call another stored function, with independent nested inputs", () => {
	const document = functionDocument();
	document.nodes.outerEntry = node("create-function", { name: "outer", args: ["value"] });
	document.nodes.inner = node("apply-function", { name: "double" });
	document.nodes.outerReturn = node("return");
	document.edges.f1 = edge("outerEntry", "inner");
	document.edges.f2 = edge("inner", "outerReturn");
	document.nodes.callA.data.name = "outer";
	document.functions.outer = { entry: "outerEntry", nodes: ["inner", "outerReturn"], return: "outerReturn" };
	assert.equal(evaluate(document, { ...kit, double }).callA.outputs.value, 6);
});

test("a malformed saved function errors its call without crashing other nodes", () => {
	const document = doc(
		{ bad: node("apply-function", { name: "bad" }), fine: node("source", { value: 9 }) },
		{},
		{ bad: { entry: "missing" } }
	);
	const results = evaluate(document, kit);
	assert.match(results.bad.error, /function/);
	assert.equal(results.fine.outputs.value, 9);
});

test("only declared arguments reach a function's body, each by its name", () => {
	const document = functionDocument();
	document.nodes.entry.data.args = ["size"];
	document.edges.e1 = { from: { node: "entry", output: "size" }, to: { node: "body", input: "value" } };
	document.nodes.n = node("source", { value: 5 });
	document.edges.e3 = { from: { node: "n", output: "value" }, to: { node: "callA", input: "size" } };
	const results = evaluate(document, { ...kit, double });
	assert.equal(results.callA.outputs.value, 10, "size → value inside the body");
	assert.equal(results.callB.outputs.value, 0, "callB passes no size, so the body falls back to its default");
});

test("a create-function's arguments are its outputs and the inputs of every call to it", () => {
	const document = functionDocument();
	assert.deepEqual(functionPorts(document, kit, "entry"), { inputs: [], outputs: ["value"] });
	assert.deepEqual(functionPorts(document, kit, "callA"), { inputs: ["value"], outputs: [] });
	document.nodes.callA.data.name = "missing";
	assert.deepEqual(functionPorts(document, kit, "callA"), { inputs: [], outputs: [] });
	assert.equal(functionPorts(document, kit, "a"), null);
});
