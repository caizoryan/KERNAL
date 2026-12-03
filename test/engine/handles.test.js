import { test } from "node:test";
import assert from "node:assert/strict";
import { compileGraph, evaluateGraph, routeHandleEdits, blockedHandleInputs } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";

const node = (component, data = {}) => ({ component, data });
const wire = (from, output, to, input, handles) => ({ from: { node: from, output }, to: { node: to, input }, ...(handles === undefined ? {} : { handles }) });

test("Value Handles route enabled wires, block muted wires, and stop timed edits while playing", () => {
 const components = { source: { time: true, schema: { value: {} }, transform: (_, data) => ({ value: data.value }), editOutput: (_, value) => ({ input: "value", value }) }, target: { schema: { width: {} }, transform: (inputs) => inputs } };
 const document = deepFreeze({ nodes: { source: node("source", { value: 4 }), target: node("target") }, edges: { e: wire("source", "value", "target", "width", true) } });
 const result = evaluateGraph(compileGraph(document, components), { document, components });
 assert.deepEqual(routeHandleEdits(result, document, { target: { width: 9 } }), { source: { value: 9 } });
 assert.deepEqual(routeHandleEdits(result, document, { target: { width: 9 } }, { playing: true }), {});
 assert.deepEqual(blockedHandleInputs(result, document, "target", { playing: true }), ["width"]);
 const muted = deepFreeze({ ...document, edges: { e: wire("source", "value", "target", "width", false) } });
 const next = evaluateGraph(compileGraph(muted, components), { document: muted, components });
 assert.deepEqual(blockedHandleInputs(next, muted, "target"), ["width"]);
});

test("disjoint Value Handle parts merge against the stored value", () => {
 const components = { pad: { schema: { point: {} }, transform: (_, d) => d.point, editOutput: (output, value, { stored }) => ({ input: "point", part: output, value, base: stored.point }) }, target: { schema: { x: {}, y: {} }, transform: (inputs) => inputs } };
 const document = deepFreeze({ nodes: { pad: node("pad", { point: { x: 1, y: 2, label: "kept" } }), target: node("target") }, edges: { x: wire("pad", "x", "target", "x", true), y: wire("pad", "y", "target", "y", true) } });
 const result = evaluateGraph(compileGraph(document, components), { document, components });
 assert.deepEqual(routeHandleEdits(result, document, { target: { x: 8, y: 9 } }), { pad: { point: { x: 8, y: 9, label: "kept" } } });
});

test("Core pad and dimension keep edits out of their evaluated outputs", async () => {
 await import("../../scripts/core-imports.js");
 const pad = await import("../../components/core/slider2D/slider2D.js");
 const dimension = await import("../../components/core/dimension/dimension.js");
 assert.deepEqual(pad.transform({}, { point: { x: 2, y: 3 } }), { x: 2, y: 3 });
 assert.deepEqual(pad.editOutput("x", 9, { inputs: {}, data: { point: { x: 2, y: 3 } }, stored: { point: { x: 2, y: 3 } }, wired: [] }), { input: "point", part: "x", base: { x: 2, y: 3 }, value: 9 });
 assert.deepEqual(dimension.transform({}, { x: 1, y: 2, width: 3, height: 4 }), { marks: [], x: 1, y: 2, width: 3, height: 4 });
 assert.deepEqual(dimension.editOutput("width", -1, { wired: [] }), { input: "width", value: 0 });
});
