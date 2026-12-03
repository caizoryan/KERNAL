import { test } from "node:test";
import assert from "node:assert/strict";
import { compileGraph, evaluateGraph, recompile, renameNode, applyTransaction } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";
import * as entry from "../../components/core/create-function/create-function.js";
import * as call from "../../components/core/apply-function/apply-function.js";
import * as returned from "../../components/core/return/return.js";

const components = { entry, call, returned, number: { schema: { value: {} }, transform: (_, d) => ({ value: d.value }) }, shape: { inputs: { x: {}, marks: { kind: "marks" } }, outputs: { marks: { kind: "marks" } }, transform: (i, d) => ({ marks: [{ x: i.x, y: d.y }] }), handle: (i) => ({ hit: () => true, x: i.x }) }, frame: { inputs: { marks: { kind: "marks" } }, outputs: { marks: { kind: "marks" } }, handles: "level", transform: (i) => ({ marks: i.marks }), handle: () => ({ frame: true }) } };
const node = (component, data = {}) => ({ component, data });
const edge = (source, output, target, input, extra = {}) => ({ from: { node: source, output }, to: { node: target, input }, ...extra });

test("compiled Functions evaluate independent calls and forward each placement's results", () => {
 const document = deepFreeze({ nodes: { entry: node("entry", { name: "f", args: ["x"] }), shape: node("shape", { y: 3 }), ret: node("returned"), a: node("number", { value: 10 }), b: node("number", { value: 20 }), first: node("call", { name: "f" }), second: node("call", { name: "f" }), frame: node("frame") }, edges: { arg: edge("entry", "x", "shape", "x"), result: edge("shape", "marks", "ret", "marks"), a: edge("a", "value", "first", "x"), b: edge("b", "value", "second", "x"), out: edge("first", "marks", "frame", "marks") } });
 const graph = compileGraph(document, components);
 assert.equal(graph.subgraphs.size, 1);
 const result = evaluateGraph(graph, { document, components });
 assert.deepEqual(result.outputs.first.marks, [{ x: 10, y: 3 }]);
 assert.deepEqual(result.outputs.second.marks, [{ x: 20, y: 3 }]);
 assert.equal(result.results.first.handles[0].handle.results.shape.inputs.x, 10);
 assert.equal(result.results.second.handles[0].handle.results.shape.inputs.x, 20);
 assert.equal(result.results.frame.handles[0].handle.children.length, 1);
 const changed = deepFreeze({ ...document, nodes: { ...document.nodes, shape: node("shape", { y: 7 }) } });
 assert.equal(recompile(graph, document, changed, components), graph);
 assert.equal(evaluateGraph(graph, { document: changed, components, prev: result }).outputs.first.marks[0].y, 7);
});

test("nested calls forward Handles and unknown Functions fail at their own node", () => {
 const document = deepFreeze({ nodes: { outer: node("entry", { name: "outer", args: ["x"] }), inner: node("entry", { name: "inner", args: ["x"] }), shape: node("shape", { y: 4 }), innerReturn: node("returned"), innerCall: node("call", { name: "inner" }), outerReturn: node("returned"), value: node("number", { value: 12 }), call: node("call", { name: "outer" }), bad: node("call", { name: "missing" }) }, edges: { a: edge("inner", "x", "shape", "x"), b: edge("shape", "marks", "innerReturn", "marks"), c: edge("outer", "x", "innerCall", "x"), d: edge("innerCall", "marks", "outerReturn", "marks"), e: edge("value", "value", "call", "x") } });
 const graph = compileGraph(document, components);
 const result = evaluateGraph(graph, { document, components });
 assert.deepEqual(result.outputs.call.marks, [{ x: 12, y: 4 }]);
 assert.match(result.results.bad.error, /unknown function/);
 const nested = result.results.call.handles[0].handle;
 assert.equal(nested.children[0].handle.results.shape.inputs.x, 12);
});

test("muted Handles on a return edge do not leave a call", () => {
 const document = deepFreeze({ nodes: { e: node("entry", { name: "f", args: ["x"] }), s: node("shape"), r: node("returned"), v: node("number", { value: 1 }), c: node("call", { name: "f" }) }, edges: { a: edge("e", "x", "s", "x"), b: edge("s", "marks", "r", "marks", { handles: false }), c: edge("v", "value", "c", "x") } });
 const result = evaluateGraph(compileGraph(document, components), { document, components });
 assert.deepEqual(result.outputs.c.marks, [{ x: 1, y: undefined }]);
 assert.deepEqual(result.results.c.handles, []);
});

test("a zero-argument Function can name its return without recompiling on data edits", () => {
 const document = deepFreeze({ nodes: { entry: node("entry", { name: "constant", args: [], return: "ret" }), value: node("number", { value: 17 }), ret: node("returned"), call: node("call", { name: "constant" }) }, edges: { result: edge("value", "value", "ret", "value") } });
 const graph = compileGraph(document, components);
 assert.equal(evaluateGraph(graph, { document, components }).outputs.call.value, 17);
 const changed = deepFreeze({ ...document, nodes: { ...document.nodes, value: node("number", { value: 23 }) } });
 assert.equal(recompile(graph, document, changed, components), graph);
 assert.equal(evaluateGraph(graph, { document: changed, components }).outputs.call.value, 23);
});

 test("renaming a return keeps an explicit Function reference", () => {
 const document = deepFreeze({ nodes: { entry: node("core/create-function", { name: "f", return: "ret" }), ret: node("returned") }, edges: {} });
 const changed = applyTransaction(document, renameNode(document, "ret", "answer"));
 assert.equal(changed.nodes.entry.data.return, "answer");
});

test("Function instances own separate evaluation resources", () => {
 const components = { ...globalThis.Object.fromEntries(Object.entries({ entry, call, returned })), resource: { inputs: { value: {} }, transform: (inputs, data, ctx) => ({ value: ctx.resource("slot", () => ({ value: inputs.value })).value }) } };
 const document = deepFreeze({ nodes: { entry: node("entry", { name: "f", args: ["value"] }), body: node("resource"), ret: node("returned"), a: node("call", { name: "f", value: 1 }), b: node("call", { name: "f", value: 2 }) }, edges: { arg: edge("entry", "value", "body", "value"), ret: edge("body", "value", "ret", "value") } });
 // Values on a call arrive as Wires, so give the two instances different sources.
 const withArgs = deepFreeze({ ...document, nodes: { ...document.nodes, one: node("number", { value: 1 }), two: node("number", { value: 2 }) }, edges: { ...document.edges, a: edge("one", "value", "a", "value"), b: edge("two", "value", "b", "value") } });
 components.number = { schema: { value: {} }, transform: (_, data) => ({ value: data.value }) };
 const slots = new Map();
 const resources = { get(id, component, key, make) { if (!slots.has(id)) slots.set(id, make()); return slots.get(id); } };
 const result = evaluateGraph(compileGraph(withArgs, components), { document: withArgs, components, resources });
 assert.equal(result.outputs.a.value, 1);
 assert.equal(result.outputs.b.value, 2);
 assert.equal(Object.keys(result.resourceResults).filter((id) => id.includes("body")).length, 3);
});
