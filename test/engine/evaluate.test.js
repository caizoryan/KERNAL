import { test } from "node:test";
import assert from "node:assert/strict";
import { compileGraph, evaluateGraph, topologyChanged, recompile, applyTransaction } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";

const calls = {};
const count = (name, fn) => (...args) => ((calls[name] = (calls[name] ?? 0) + 1), fn(...args));
const comps = {
	"t/num": { schema: { value: { kind: "number", default: 0 } }, transform: count("num", (i, d) => ({ value: i.value ?? d.value })) },
	"t/add": { schema: { values: { kind: "number", collect: true } }, transform: count("add", (i) => ({ value: (i.values ?? []).reduce((a, b) => a + b, 0) })) },
	"t/clock": { time: true, schema: {}, transform: count("clock", (i, d, ctx) => ({ value: ctx.time })) },
	"t/sign": { schema: { value: { kind: "number", default: 0 } }, transform: count("sign", (i, d) => ({ value: Math.sign(i.value ?? d.value) })) },
};
const n = (component, data = {}) => ({ component, x: 0, y: 0, data });
const wire = (from, to, order) => ({ from: { node: from, output: "value" }, to: { node: to, input: "values" }, ...(order ? { order } : {}) });
const reset = () => Object.keys(calls).forEach((k) => delete calls[k]);

const base = () =>
	deepFreeze({
		nodes: { a: n("t/num", { value: 1 }), b: n("t/num", { value: 2 }), sum: n("t/add"), sign: n("t/sign"), clock: n("t/clock") },
		edges: { e1: wire("a", "sum", "b"), e2: wire("b", "sum", "a"), e3: { from: { node: "sum", output: "value" }, to: { node: "sign", input: "value" } } },
	});

test("compileGraph: incoming sorted by order, outgoing, topo order, timed nodes", () => {
	const g = compileGraph(base(), comps);
	assert.deepEqual(g.incoming.get("sum").map((e) => e.id), ["e2", "e1"]);
	assert.deepEqual(g.outgoing.get("a").map((e) => e.id), ["e1"]);
	assert.ok(g.topoOrder.indexOf("a") < g.topoOrder.indexOf("sum") && g.topoOrder.indexOf("sum") < g.topoOrder.indexOf("sign"));
	assert.deepEqual(g.timedNodes, ["clock"]);
	assert.equal(g.cyclic.size, 0);
	assert.ok(g.subgraphs instanceof Map && g.subgraphs.size === 0);
});

test("evaluation delivers wires, collecting inputs in edge order", () => {
	const d = base();
	const { outputs } = evaluateGraph(compileGraph(d, comps), { document: d, components: comps });
	assert.equal(outputs.sum.value, 3);
	assert.equal(outputs.sign.value, 1);
});

test("data edits and time ticks reuse the compiled graph", () => {
	const d1 = base();
	const g = compileGraph(d1, comps);
	const d2 = deepFreeze(applyTransaction(d1, { operations: [{ type: "set", path: ["nodes", "a", "data", "value"], value: 10 }, { type: "set", path: ["nodes", "a", "x"], value: 99 }] }));
	assert.equal(topologyChanged(d1, d2, comps, comps), false);
	assert.equal(recompile(g, d1, d2, comps), g);
	const d3 = deepFreeze(applyTransaction(d1, { operations: [{ type: "remove", path: ["edges", "e1"] }] }));
	assert.equal(topologyChanged(d1, d3, comps, comps), true);
	assert.notEqual(recompile(g, d1, d3, comps), g);
	assert.equal(topologyChanged(d1, d1, comps, { ...comps }), true);
	const d4 = deepFreeze(applyTransaction(d1, { operations: [{ type: "set", path: ["edges", "e1", "order"], value: "z" }] }));
	assert.equal(topologyChanged(d1, d4, comps, comps), true);
});

test("early cut-off: unchanged nodes are skipped, downstream stops when outputs are unchanged", () => {
	const d1 = base();
	const g = compileGraph(d1, comps);
	reset();
	const r1 = evaluateGraph(g, { document: d1, components: comps, time: 0 });
	assert.deepEqual(calls, { num: 2, add: 1, sign: 1, clock: 1 });

	// identical rerun with a time tick: only the timed node runs
	reset();
	const r2 = evaluateGraph(g, { document: d1, components: comps, time: 1, prev: r1 });
	assert.deepEqual(calls, { clock: 1 });
	assert.equal(r2.outputs.sum, r1.outputs.sum);

	// a data edit on `a` that changes the sum: a, sum, sign re-run; b and clock do not
	const d2 = deepFreeze(applyTransaction(d1, { operations: [{ type: "set", path: ["nodes", "a", "data", "value"], value: 5 }] }));
	reset();
	const r3 = evaluateGraph(g, { document: d2, components: comps, time: 1, prev: r2 });
	assert.deepEqual(calls, { num: 1, add: 1, sign: 1 });
	assert.equal(r3.outputs.sum.value, 7);

	// editing only sign's own data re-runs sign alone; its wired input still wins, so its output value is unchanged
	const d3 = deepFreeze(applyTransaction(d1, { operations: [{ type: "remove", path: ["edges", "e1"] }] }));
	assert.equal(topologyChanged(d1, d3, comps, comps), true);
	assert.notEqual(recompile(g, d1, d3, comps), g);
	assert.equal(topologyChanged(d1, d1, comps, { ...comps }), true);
	const d4 = deepFreeze(applyTransaction(d1, { operations: [{ type: "set", path: ["edges", "e1", "order"], value: "z" }] }));
	assert.equal(topologyChanged(d1, d4, comps, comps), true);
});

test("early cut-off: unchanged nodes are skipped, downstream stops when outputs are unchanged", () => {
	const d1 = base();
	const g = compileGraph(d1, comps);
	reset();
	const r1 = evaluateGraph(g, { document: d1, components: comps, time: 0 });
	assert.deepEqual(calls, { num: 2, add: 1, sign: 1, clock: 1 });

	// identical rerun with a time tick: only the timed node runs
	reset();
	const r2 = evaluateGraph(g, { document: d1, components: comps, time: 1, prev: r1 });
	assert.deepEqual(calls, { clock: 1 });
	assert.equal(r2.outputs.sum, r1.outputs.sum);

	// a data edit on `a` that changes the sum: a, sum, sign re-run; b and clock do not
	const d2 = deepFreeze(applyTransaction(d1, { operations: [{ type: "set", path: ["nodes", "a", "data", "value"], value: 5 }] }));
	reset();
	const r3 = evaluateGraph(g, { document: d2, components: comps, time: 1, prev: r2 });
	assert.deepEqual(calls, { num: 1, add: 1, sign: 1 });
	assert.equal(r3.outputs.sum.value, 7);

	// an edit that changes `a` but not sign's input... sign's input is the sum, so change a so the sum
	// stays equal: swap values between a and b in two steps is awkward; instead edit only a's output-neutral field
	const d3 = deepFreeze(applyTransaction(d2, { operations: [{ type: "set", path: ["nodes", "sign", "data"], value: { value: 5 } }] }));
	reset();
	const r4 = evaluateGraph(g, { document: d3, components: comps, time: 1, prev: r3 });
	assert.deepEqual(calls, { sign: 1 });
	assert.equal(r4.outputs.sign.value, r3.outputs.sign.value);
	assert.equal(r4.outputs.sum, r3.outputs.sum);
});

test("an upstream rerun whose outputs are shallow-equal cuts off downstream", () => {
	const d1 = base();
	const g = compileGraph(d1, comps);
	const r1 = evaluateGraph(g, { document: d1, components: comps });
	// sign(1) -> sign(5) stays 1 on the output, so changing sum's data input must not rerun nodes after sign
	const d2 = deepFreeze(applyTransaction(d1, { operations: [{ type: "set", path: ["nodes", "a", "data", "value"], value: 4 }] }));
	reset();
	const r2 = evaluateGraph(g, { document: d2, components: comps, prev: r1 });
	assert.equal(calls.sign, 1);
	assert.equal(r2.outputs.sign, r1.outputs.sign); // reused: same object
});

test("cycles are isolated: reported, not evaluated, the rest still evaluates", () => {
	const d = deepFreeze({
		nodes: { x: n("t/add"), y: n("t/add"), ok: n("t/num", { value: 4 }), after: n("t/sign"), self: n("t/add") },
		edges: {
			c1: wire("x", "y"),
			c2: wire("y", "x"),
			c3: { from: { node: "y", output: "value" }, to: { node: "after", input: "value" } },
			c4: { from: { node: "ok", output: "value" }, to: { node: "after", input: "value" }, order: "z" },
			c5: { from: { expression: "@self.value + 1" }, to: { node: "self", input: "values" } },
		},
	});
	const g = compileGraph(d, comps);
	assert.deepEqual([...g.cyclic].sort(), ["self", "x", "y"]);
	const { outputs, results } = evaluateGraph(g, { document: d, components: comps });
	assert.equal(results.x.cyclic, true);
	assert.equal(outputs.x, undefined);
	assert.equal(outputs.ok.value, 4);
	assert.equal(outputs.after.value, 1); // takes `ok`; the cyclic source delivers nothing
});

test("passThrough hands inputs on; unknown components are reported", () => {
	const d = deepFreeze({ nodes: { a: n("t/num", { value: 6 }), p: { ...n("t/sign"), passThrough: true }, q: n("t/nope") }, edges: { e: { from: { node: "a", output: "value" }, to: { node: "p", input: "value" } } } });
	const { outputs, results } = evaluateGraph(compileGraph(d, comps), { document: d, components: comps });
	assert.equal(outputs.p.value, 6);
	assert.equal(results.q.missingComponent, "t/nope");
});

test("a wire from a missing node is broken(missing) and reconnects on create", () => {
	let d = deepFreeze({ nodes: { s: n("t/sign", { value: 3 }) }, edges: { e: { from: { node: "later", output: "value" }, to: { node: "s", input: "value" } } } });
	let r = evaluateGraph(compileGraph(d, comps), { document: d, components: comps });
	assert.equal(r.results.s.broken[0].reason, "missing");
	assert.equal(r.outputs.s.value, 1);
	d = deepFreeze(applyTransaction(d, { operations: [{ type: "insert", path: ["nodes", "later"], value: n("t/num", { value: -5 }) }] }));
	r = evaluateGraph(compileGraph(d, comps), { document: d, components: comps });
	assert.equal(r.outputs.s.value, -1);
});

test("handles are produced and reused on cut-off", () => {
	let made = 0;
	const c = { "t/h": { schema: { value: { default: 1 } }, transform: (i, d) => ({ value: d.value }), handle: () => ({ hit: ++made }) } };
	const d = deepFreeze({ nodes: { h: n("t/h") }, edges: {} });
	const g = compileGraph(d, c);
	const r1 = evaluateGraph(g, { document: d, components: c });
	const r2 = evaluateGraph(g, { document: d, components: c, prev: r1 });
	assert.equal(made, 1);
	assert.equal(r2.handles.h, r1.handles.h);
});

test("a wire from an output the upstream node does not have is reported as missing", () => {
	const d = deepFreeze({ nodes: { a: n("t/num", { value: 2 }), s: n("t/sign", { value: -3 }) }, edges: { e: { from: { node: "a", output: "nope" }, to: { node: "s", input: "value" } } } });
	const r = evaluateGraph(compileGraph(d, comps), { document: d, components: comps });
	assert.equal(r.results.s.broken[0].reason, "missing");
	assert.equal(r.results.s.broken[0].edge, "e");
	assert.equal(r.outputs.s.value, -1);
});

test("recompile reuses the graph when components are left undefined", () => {
	const d = deepFreeze({ nodes: {}, edges: {} });
	const g = compileGraph(d);
	assert.equal(recompile(g, d, d), g);
});

test("a transform that throws breaks only its node: it reports the error and delivers nothing", () => {
	const broken = { ...comps, "t/boom": { schema: {}, transform: () => { throw new Error("boom"); } } };
	const d = deepFreeze({ nodes: { a: n("t/num", { value: 4 }), boom: n("t/boom"), sum: n("t/add") }, edges: { e1: wire("a", "sum"), e2: wire("boom", "sum") } });
	const g = compileGraph(d, broken);
	const first = evaluateGraph(g, { document: d, components: broken });
	assert.equal(first.results.boom.error, "boom");
	assert.equal(first.outputs.sum.value, 4);
	const again = evaluateGraph(g, { document: d, components: broken, prev: first });
	assert.equal(again.results.boom.error, "boom");
});

test("a handle that throws keeps the node's good outputs and reports the error", () => {
	const c = { "t/h": { schema: { value: { kind: "number", default: 3 } }, transform: (i, d) => ({ value: d.value }), handle: () => { throw new Error("bad handle"); } } };
	const d = deepFreeze({ nodes: { a: n("t/h") }, edges: {} });
	const r = evaluateGraph(compileGraph(d, c), { document: d, components: c });
	assert.equal(r.outputs.a.value, 3);
	assert.equal(r.results.a.error, "bad handle");
});
