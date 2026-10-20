// Seam 1: evaluation semantics on small hand-built Documents.

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, createEvaluator } from "../core/evaluate.js";

const source = {
	id: "source",
	schema: { value: { kind: "number", default: 0 } },
	inputs: {},
	outputs: { value: {} },
	transform: (_inputs, data) => ({ value: data.value }),
};
const echo = (inputs) => ({ ...inputs });
const typed = {
	id: "typed",
	schema: { a: { kind: "number", default: 7 } },
	inputs: { a: { kind: "number" } },
	outputs: {},
	transform: echo,
};
const collector = { id: "collector", schema: {}, inputs: { items: { kind: "number", collect: true } }, outputs: {}, transform: echo };
const pair = { id: "pair", schema: {}, inputs: {}, outputs: {}, transform: (_inputs, data) => ({ ...data }) };
const merge = { id: "merge", schema: {}, inputs: "ANY", outputs: {}, transform: echo };
const kit = { source, typed, collector, pair, merge };

const doc = (nodes, edges = {}) => ({ nodes, edges, variables: {}, functions: {} });
const node = (component, data = {}) => ({ component, x: 0, y: 0, data });
const edge = (from, output, to, input) => ({ from: { node: from, output }, to: { node: to, input } });

test("a typed slot takes the last edge-fed value in edge order, else node data, else the schema default", () => {
	const fed = doc(
		{ s1: node("source", { value: 1 }), s2: node("source", { value: 2 }), t: node("typed", { a: 5 }) },
		{ e2: edge("s2", "value", "t", "a"), e1: edge("s1", "value", "t", "a") }
	);
	assert.deepEqual(evaluate(fed, kit).t.outputs, { a: 1 });
	assert.deepEqual(evaluate(doc({ t: node("typed", { a: 5 }) }), kit).t.outputs, { a: 5 });
	assert.deepEqual(evaluate(doc({ t: node("typed") }), kit).t.outputs, { a: 7 });
});

test("a collect slot accumulates every edge-fed value in edge order, and is empty when unfed", () => {
	const fed = doc(
		{ s1: node("source", { value: 1 }), s2: node("source", { value: 2 }), s3: node("source", { value: 3 }), c: node("collector") },
		{ e3: edge("s3", "value", "c", "items"), e1: edge("s1", "value", "c", "items"), e2: edge("s2", "value", "c", "items") }
	);
	assert.deepEqual(evaluate(fed, kit).c.outputs, { items: [3, 1, 2] });
	assert.deepEqual(evaluate(doc({ c: node("collector") }), kit).c.outputs, { items: [] });
});


test("ANY merges every delivered key over node data, later edges winning", () => {
	const document = doc(
		{ p1: node("pair", { x: 1, y: 1 }), p2: node("pair", { y: 2 }), s: node("source", { value: 9 }), m: node("merge", { x: 0, z: 0 }) },
		{ e1: edge("p1", "x", "m", "x"), e2: edge("p1", "y", "m", "y"), e3: edge("p2", "y", "m", "y"), e4: edge("s", "value", "m", "w") }
	);
	assert.deepEqual(evaluate(document, kit).m.outputs, { x: 1, y: 2, z: 0, w: 9 });
});

test("an edge that names no port delivers nothing", () => {
	const document = doc(
		{ s: node("source", { value: 9 }), t: node("typed", { a: 1 }) },
		{ e1: { from: { node: "s" }, to: { node: "t" } }, e2: { from: { node: "s", output: "value" }, to: { node: "t" } } }
	);
	assert.deepEqual(evaluate(document, kit).t.outputs, { a: 1 });
});

test("a cycle marks only its nodes as errored; nodes downstream of it see no value and use defaults", () => {
	const document = doc(
		{
			s: node("source", { value: 1 }),
			a: node("typed", { a: 10 }),
			b: node("typed"),
			after: node("typed"),
			apart: node("source", { value: 4 }),
		},
		{
			e1: edge("s", "value", "a", "a"),
			e2: edge("a", "a", "b", "a"),
			e3: edge("b", "a", "a", "a"),
			e4: edge("b", "a", "after", "a"),
		}
	);
	const results = evaluate(document, kit);
	assert.match(results.a.error, /cycle/);
	assert.match(results.b.error, /cycle/);
	assert.deepEqual(results.s.outputs, { value: 1 });
	assert.deepEqual(results.after.outputs, { a: 7 });
	assert.deepEqual(results.apart.outputs, { value: 4 });
});

const broken = {
	id: "broken",
	schema: {},
	inputs: {},
	outputs: { a: {} },
	transform: () => {
		throw new Error("bad fold");
	},
};

test("a throwing transform, a missing component or a failed component file errors only its nodes", () => {
	const document = doc(
		{
			x: node("broken"),
			gone: node("lineEditor"),
			failed: node("fold"),
			afterX: node("typed"),
			afterGone: node("typed"),
			s: node("source", { value: 3 }),
			fine: node("typed"),
		},
		{
			e1: edge("x", "a", "afterX", "a"),
			e2: edge("gone", "a", "afterGone", "a"),
			e3: edge("s", "value", "fine", "a"),
		}
	);
	const results = evaluate(document, { ...kit, broken }, { failures: { fold: "fold.js: SyntaxError: Unexpected token" } });
	assert.equal(results.x.error, "bad fold");
	assert.match(results.gone.error, /unknown component "lineEditor"/);
	assert.match(results.failed.error, /fold\.js: SyntaxError/);
	assert.deepEqual(results.afterX.outputs, { a: 7 });
	assert.deepEqual(results.afterGone.outputs, { a: 7 });
	assert.deepEqual(results.fine.outputs, { a: 3 });
});

test("evaluation never writes into the Document", () => {
	const freeze = (value) => {
		if (value && typeof value === "object") for (const inner of Object.values(Object.freeze(value))) freeze(inner);
		return value;
	};
	const document = freeze(
		doc(
			{
				p: node("pair", { x: 1 }),
				m: node("merge", { y: 2 }),
				s: node("source"),
				c: node("collector"),
				t: node("typed"),
			},
			{ e1: edge("p", "x", "m", "x"), e3: edge("s", "value", "c", "items"), e4: edge("s", "value", "t", "a") }
		)
	);
	const before = structuredClone(document);
	const results = evaluate(document, kit);
	assert.deepEqual(document, before);
	assert.ok(Object.values(results).every((result) => "outputs" in result));
});

test("only nodes downstream of a change re-evaluate, once per tick, in topological order", () => {
	const ran = [];
	const counted = (component) => ({ ...component, transform: (inputs, data) => (ran.push(data.name), component.transform(inputs, data)) });
	const tracked = { source: counted(source), typed: counted(typed) };
	const ticks = [];
	const seen = [];
	const evaluator = createEvaluator(tracked, { schedule: (tick) => ticks.push(tick), onResults: (results) => seen.push(results) });

	// a → b → c, and an unrelated d. Edge order lists c's feed first so order can't come from edges.
	let document = doc(
		{
			c: node("typed", { name: "c" }),
			b: node("typed", { name: "b" }),
			a: node("source", { name: "a", value: 1 }),
			d: node("source", { name: "d", value: 9 }),
		},
		{ e2: edge("b", "a", "c", "a"), e1: edge("a", "value", "b", "a") }
	);
	evaluator.update(document);
	assert.equal(ticks.length, 1);
	ticks.shift()();
	assert.deepEqual(ran.sort(), ["a", "b", "c", "d"]);
	assert.deepEqual(seen.at(-1).c.outputs, { a: 1 });

	ran.length = 0;
	document = { ...document, nodes: { ...document.nodes, a: node("source", { name: "a", value: 2 }) } };
	evaluator.update(document);
	document = { ...document, nodes: { ...document.nodes, a: node("source", { name: "a", value: 3 }), d: { ...document.nodes.d, x: 50 } } };
	evaluator.update(document);
	assert.equal(ticks.length, 1);
	ticks.shift()();
	assert.deepEqual(ran, ["a", "b", "c"]);
	assert.deepEqual(evaluator.results().c.outputs, { a: 3 });
	assert.deepEqual(evaluator.results().d.outputs, { value: 9 });

	ran.length = 0;
	const { e1, ...rest } = document.edges;
	evaluator.update({ ...document, edges: rest });
	ticks.shift()();
	assert.deepEqual(ran, ["b", "c"]);
	assert.deepEqual(evaluator.results().c.outputs, { a: 7 });
});

// A component that declares `time` receives the clock's time; its transform stays pure.
const wave = {
	id: "wave",
	time: true,
	schema: {},
	inputs: {},
	outputs: { x: {} },
	transform: (_inputs, _data, { time }) => ({ x: 100 + 50 * time }),
};

test("time is an input: a node that declares it gets the same outputs for the same time, and only time-fed nodes re-run as it advances", () => {
	const document = doc(
		{ w: node("wave"), t: node("typed", { name: "t" }), s: node("source", { name: "s", value: 1 }) },
		{ e1: edge("w", "x", "t", "a") }
	);
	assert.deepEqual(evaluate(document, { ...kit, wave }, { time: 2 }).t.outputs, { a: 200 });
	assert.deepEqual(evaluate(document, { ...kit, wave }, { time: 2 }), evaluate(document, { ...kit, wave }, { time: 2 }));

	const ran = [];
	const counted = (component) => ({ ...component, transform: (...args) => (ran.push(args[1].name), component.transform(...args)) });
	const ticks = [];
	const evaluator = createEvaluator({ wave, typed: counted(typed), source: counted(source) }, { schedule: (tick) => ticks.push(tick) });
	evaluator.update(document);
	ticks.shift()();
	assert.deepEqual(evaluator.results().t.outputs, { a: 100 });

	ran.length = 0;
	evaluator.setTime(0.5);
	evaluator.setTime(1);
	assert.equal(ticks.length, 1);
	ticks.shift()();
	assert.deepEqual(ran, ["t"]);
	assert.deepEqual(evaluator.results().t.outputs, { a: 150 });

	// Stepping back to an exact time reproduces its outputs.
	evaluator.setTime(2);
	ticks.shift()();
	evaluator.setTime(1);
	ticks.shift()();
	assert.deepEqual(evaluator.results().t.outputs, { a: 150 });
});

test("advancing time does no work when no node declares it", () => {
	const ticks = [];
	const evaluator = createEvaluator(kit, { schedule: (tick) => ticks.push(tick) });
	evaluator.update(doc({ s: node("source", { value: 1 }) }));
	ticks.shift()();
	evaluator.setTime(3);
	assert.equal(ticks.length, 0);
});

test("reloading component modules re-evaluates existing nodes and recovers missing components without changing the Document", () => {
	const ticks = [];
	const document = doc({ s: node("source", { value: 3 }), new: node("new") });
	const before = structuredClone(document);
	const evaluator = createEvaluator(kit, { schedule: (tick) => ticks.push(tick) });
	evaluator.update(document);
	ticks.shift()();
	assert.match(evaluator.results().new.error, /unknown component/);
	evaluator.reload({
		...kit,
		source: { ...source, transform: () => ({ value: 42 }) },
		new: { ...source, transform: () => ({ value: 9 }) },
	});
	ticks.shift()();
	assert.equal(evaluator.results().s.outputs.value, 42);
	assert.equal(evaluator.results().new.outputs.value, 9);
	evaluator.reload({ source }, { new: "new.js failed to load" });
	ticks.shift()();
	assert.match(evaluator.results().new.error, /failed to load/);
	assert.deepEqual(document, before);
});

test("a node that invalidates itself re-evaluates with everything downstream of it, on the next tick", () => {
	const ran = [];
	let invalidateA;
	const loading = {
		...source,
		id: "loading",
		transform: (inputs, data, context) => ((invalidateA = context.invalidate), ran.push(data.name), source.transform(inputs, data)),
	};
	const tracked = { loading, typed: { ...typed, transform: (inputs, data) => (ran.push(data.name), echo(inputs)) }, source };
	const ticks = [];
	const evaluator = createEvaluator(tracked, { schedule: (tick) => ticks.push(tick) });
	evaluator.update(doc({ a: node("loading", { name: "a", value: 1 }), b: node("typed", { name: "b" }), d: node("source") }, { e1: edge("a", "value", "b", "a") }));
	ticks.shift()();
	ran.length = 0;

	invalidateA();
	invalidateA();
	assert.equal(ticks.length, 1);
	ticks.shift()();
	assert.deepEqual(ran, ["a", "b"]);
});

test("a muted edge evaluates as no connection, and unmuting it restores what it carries", () => {
	const ticks = [];
	const seen = [];
	const evaluator = createEvaluator(kit, { schedule: (tick) => ticks.push(tick), onResults: (results) => seen.push(results) });
	const wired = (muted) => doc({ s: node("source", { value: 3 }), t: node("typed", { a: 7 }) }, { e: { ...edge("s", "value", "t", "a"), ...(muted && { muted: true }) } });

	assert.deepEqual(evaluate(wired(true), kit).t.outputs, { a: 7 });
	assert.deepEqual(evaluate(wired(true), kit).t.wired, []);

	evaluator.update(wired(false));
	ticks.shift()();
	assert.deepEqual(seen.at(-1).t.outputs, { a: 3 });
	evaluator.update(wired(true));
	ticks.shift()();
	assert.deepEqual(seen.at(-1).t.outputs, { a: 7 }, "muting re-evaluates the node it fed");
	evaluator.update(wired(false));
	ticks.shift()();
	assert.deepEqual(seen.at(-1).t.outputs, { a: 3 });
});
