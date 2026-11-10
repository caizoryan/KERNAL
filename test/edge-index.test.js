import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeIndex } from "../core/edge-index.js";

test("Edge index preserves order, broken reasons, and Focus adjacency", () => {
	const edges = {
		first: { from: { node: "a", output: "x" }, to: { node: "b", input: "y" } },
		muted: { from: { node: "a", output: "x" }, to: { node: "b", input: "y" }, muted: true },
		broken: { from: { node: "gone", output: "x" }, to: { node: "b", input: "y" }, reference: true },
		last: { from: { node: "c", output: "z" }, to: { node: "b", input: "y" } },
	};
	const broken = { edge: "broken", input: "y", reason: "missing" };
	const index = edgeIndex(edges, ["a", "b", "c"], { b: { broken: [broken] } });
	assert.deepEqual(index.input("b", "y").map(([id]) => id), ["first", "muted", "broken", "last"]);
	assert.equal(index.feeding("b", "y").honoured[0], "last");
	assert.deepEqual(index.feeding("b", "y").broken, broken);
	assert.equal(index.reason("broken"), "missing");
	assert.deepEqual(index.output("a", "x").map(([id]) => id), ["first", "muted"]);
	assert.deepEqual(index.neighbours("b", "in"), ["a", "a", "c"]);
	assert.deepEqual(index.outgoing("unknown"), []);
});

test("index honours the same ordered live Edges as Evaluation, including broken References", async () => {
 const { evaluate, evaluationEdges } = await import("../core/evaluate.js");
 const components = {
  number: { schema: {}, inputs: {}, outputs: { value: { kind: "number" } }, transform: (_, data) => ({ value: data.value }) },
  text: { schema: {}, inputs: {}, outputs: { value: { kind: "string" } }, transform: (_, data) => ({ value: data.value }) },
  sink: { schema: {}, inputs: { value: { kind: "number" } }, outputs: { value: { kind: "number" } }, transform: (inputs) => inputs },
 };
 const nodes = { a: { component: "number", data: { value: 1 } }, b: { component: "number", data: { value: 2 } }, c: { component: "text", data: { value: "wrong kind" } }, sink: { component: "sink", data: { value: 7 } } };
 const to = { node: "sink", input: "value" };
 const entries = [
  ["a", { from: { node: "a", output: "value" }, to }],
  ["b", { from: { node: "b", output: "value" }, to, reference: true }],
  ["kind", { from: { node: "c", output: "value" }, to, reference: true }],
  ["missing", { from: { node: "gone", output: "value" }, to, reference: true }],
  ["muted", { from: { node: "a", output: "value" }, to, muted: true }],
 ];
 for (const list of [entries, [...entries].reverse(), entries.filter(([id]) => id !== "b"), entries.slice(2)]) {
  const document = { nodes, edges: Object.fromEntries(list) };
  const results = evaluate(document, components);
  const index = edgeIndex(document.edges, Object.keys(nodes), results);
  const live = evaluationEdges(document, components);
  assert.equal(index.feeding("sink", "value").honoured?.[1], live.at(-1));
  const expected = live.length ? nodes[live.at(-1).from.node].data.value : 7;
  assert.equal(results.sink.inputs.value, expected);
  assert.equal(index.reason("kind"), "kind");
  assert.equal(index.reason("missing"), "missing");
 }
});
