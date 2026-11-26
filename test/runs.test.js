import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTextEdit, normalizeRuns, reconcileTextFields, reconcileOperations, slicesOverriding } from "../core/runs.js";
import { editGesture } from "../core/edit-gesture.js";
import { evaluate } from "../core/evaluate.js";
import { createAgentTools } from "../agent/tools.js";
import * as text from "../components/text/text.js";
import { createMemoryDocuments } from "./support/memory-documents.js";

const abc = [{ text: "ab" }, { text: "cd", weight: 700 }, { text: "ef", fill: "red" }];

test("normalizeRuns drops empty runs and joins neighbours with the same style", () => {
	assert.deepEqual(normalizeRuns([{ text: "a" }, { text: "" }, { text: "b" }, { text: "c", weight: 700 }, { text: "d", weight: 700, fill: undefined }]), [{ text: "ab" }, { text: "cd", weight: 700 }]);
	assert.deepEqual(normalizeRuns([{ text: "" }]), []);
	assert.deepEqual(normalizeRuns([{ text: "a", fill: "red", weight: 700 }, { text: "b", weight: 700, fill: "red" }]), [{ text: "ab", fill: "red", weight: 700 }]);
});

test("an insert takes the style of the character before it", () => {
	assert.deepEqual(applyTextEdit(abc, "abcXXdef"), [{ text: "ab" }, { text: "cXXd", weight: 700 }, { text: "ef", fill: "red" }]);
	assert.deepEqual(applyTextEdit(abc, "abXcdef"), [{ text: "abX" }, { text: "cd", weight: 700 }, { text: "ef", fill: "red" }]);
});

test("edits at either end", () => {
	assert.deepEqual(applyTextEdit(abc, "Zabcdef"), [{ text: "Zab" }, { text: "cd", weight: 700 }, { text: "ef", fill: "red" }], "offset 0 takes the first run's style");
	assert.deepEqual(applyTextEdit(abc, "abcdefZ"), [{ text: "ab" }, { text: "cd", weight: 700 }, { text: "efZ", fill: "red" }]);
	assert.deepEqual(applyTextEdit([{ text: "ab", weight: 700 }, { text: "c" }], "Xab" + "c"), [{ text: "Xab", weight: 700 }, { text: "c" }]);
});

test("a delete keeps the styles outside the range, and a whole run can vanish", () => {
	assert.deepEqual(applyTextEdit(abc, "abef"), [{ text: "ab" }, { text: "ef", fill: "red" }]);
	assert.deepEqual(applyTextEdit(abc, "acdef"), [{ text: "a" }, { text: "cd", weight: 700 }, { text: "ef", fill: "red" }]);
});

test("a replace takes the style of the first character it replaces, as typing over a selection does", () => {
	assert.deepEqual(applyTextEdit(abc, "abXef"), [{ text: "ab" }, { text: "X", weight: 700 }, { text: "ef", fill: "red" }]);
	assert.deepEqual(applyTextEdit(abc, "aYYf"), [{ text: "aYY" }, { text: "f", fill: "red" }]);
	assert.deepEqual(applyTextEdit(abc, "abCDef"), [{ text: "ab" }, { text: "CD", weight: 700 }, { text: "ef", fill: "red" }]);
});

test("two edits in one write each keep the styles around them", () => {
	const runs = [{ text: "Hello " }, { text: "bold", weight: 700, fill: "red" }, { text: " world" }];
	assert.deepEqual(applyTextEdit(runs, "Hello very bold world!"), [{ text: "Hello very " }, { text: "bold", weight: 700, fill: "red" }, { text: " world!" }]);
	assert.deepEqual(applyTextEdit(runs, "Hi bold"), [{ text: "Hi " }, { text: "bold", weight: 700, fill: "red" }]);
});

test("empty text and unchanged text", () => {
	assert.deepEqual(applyTextEdit(abc, ""), []);
	assert.deepEqual(applyTextEdit([], "abc"), []);
	assert.deepEqual(applyTextEdit(abc, "abcdef"), abc);
	assert.deepEqual(applyTextEdit([{ text: "a", weight: 700 }], "ab"), [{ text: "ab", weight: 700 }]);
});

test("reconcileTextFields: text alone is diffed, runs alone set text, both must agree", () => {
	const data = { text: "abcdef", runs: abc };
	assert.deepEqual(reconcileTextFields(data, { text: "abef" }), { text: "abef", runs: [{ text: "ab" }, { text: "ef", fill: "red" }] });
	assert.deepEqual(reconcileTextFields(data, { runs: [{ text: "x" }, { text: "y" }] }), { runs: [{ text: "xy" }], text: "xy" });
	assert.deepEqual(reconcileTextFields(data, { text: "xy", runs: [{ text: "xy" }] }), { text: "xy", runs: [{ text: "xy" }] });
	assert.throws(() => reconcileTextFields(data, { text: "no", runs: [{ text: "xy" }] }, { refuse: true }), /disagree/);
	assert.equal(reconcileTextFields(data, { text: "no", runs: [{ text: "xy" }] }).text, "xy");
	assert.deepEqual(reconcileTextFields({ text: "a" }, { text: "b" }), { text: "b" }, "a node without runs is untouched");
	assert.deepEqual(reconcileTextFields(data, { fill: "red" }), { fill: "red" });
	assert.deepEqual(reconcileTextFields(data, { runs: [] }), { runs: [] }, "empty runs leave text alone");
});

test("slicesOverriding counts runs giving a field another value", () => {
	assert.equal(slicesOverriding(abc, "fill", "black"), 1);
	assert.equal(slicesOverriding(abc, "fill", "red"), 0);
	assert.equal(slicesOverriding(abc, "weight", null), 1);
	assert.equal(slicesOverriding(undefined, "fill", "black"), 0);
});

test("the Inspector's text edit keeps the styles outside the changed range", () => {
	const document = { nodes: { t: { component: "text", data: { text: "abcdef", runs: abc } } } };
	const committed = [];
	const edit = editGesture({ document: () => document, preview() {}, transact: (name, operations) => committed.push(operations) }).row("text");
	edit(["t"], "abXef", false);
	assert.deepEqual(committed[0], [
		{ type: "set", path: ["nodes", "t", "data", "text"], value: "abXef" },
		{ type: "set", path: ["nodes", "t", "data", "runs"], value: [{ text: "ab" }, { text: "X", weight: 700 }, { text: "ef", fill: "red" }] },
	]);
});

test("reconcileOperations adds the other field after a single write and refuses a disagreement", () => {
	const document = { nodes: { t: { component: "text", data: { text: "abcdef", runs: abc } }, p: { component: "text", data: { text: "plain" } } } };
	const set = (id, field, value) => ({ type: "set", path: ["nodes", id, "data", field], value });
	const comps = [text];
	assert.deepEqual(reconcileOperations(document, comps, [set("t", "text", "abef")]).at(-1), set("t", "runs", [{ text: "ab" }, { text: "ef", fill: "red" }]));
	assert.deepEqual(reconcileOperations(document, comps, [set("t", "runs", [{ text: "q", weight: 700 }])].slice()).at(-1), set("t", "text", "q"));
	assert.equal(reconcileOperations(document, comps, [set("p", "text", "new")]).length, 1);
	assert.equal(reconcileOperations(document, comps, [set("t", "text", "xy"), set("t", "runs", [{ text: "xy" }])]).length, 2);
	assert.throws(() => reconcileOperations(document, comps, [set("t", "text", "no"), set("t", "runs", [{ text: "xy" }])]), /disagree/);
	const [whole] = reconcileOperations(document, comps, [{ type: "insert", path: ["nodes", "u"], value: { component: "text", data: { runs: [{ text: "hi" }] } } }]);
	assert.equal(whole.value.data.text, "hi");
});

test("agent: text alone is diffed into the runs, runs set text, a disagreement is refused", async () => {
	const documents = createMemoryDocuments({ send() {} });
	await documents.create("s");
	const tools = createAgentTools({ documents, views: {}, results: {}, listComponents: () => ({ components: [text], failures: {} }) });
	const node = async () => (await tools.getDocument("s")).nodes.t.data;
	const tx = (operations) => tools.applyTransaction("s", { name: "t", operations });
	await tx([{ type: "insert", path: ["nodes", "t"], value: { component: "text", x: 0, y: 0, data: { text: "abcdef", runs: abc } } }]);
	await tx([{ type: "set", path: ["nodes", "t", "data", "text"], value: "abXef" }]);
	assert.deepEqual(await node(), { text: "abXef", runs: [{ text: "ab" }, { text: "X", weight: 700 }, { text: "ef", fill: "red" }] });
	await tx([{ type: "set", path: ["nodes", "t", "data", "runs"], value: [{ text: "hi", weight: 700 }, { text: " there" }] }]);
	assert.deepEqual(await node(), { text: "hi there", runs: [{ text: "hi", weight: 700 }, { text: " there" }] });
	await assert.rejects(tx([{ type: "set", path: ["nodes", "t", "data", "text"], value: "nope" }, { type: "set", path: ["nodes", "t", "data", "runs"], value: [{ text: "yes" }] }]), /disagree/);
	assert.equal((await node()).text, "hi there");
	await tx([{ type: "set", path: ["nodes", "t", "data", "text"], value: "same" }, { type: "set", path: ["nodes", "t", "data", "runs"], value: [{ text: "same" }] }]);
	assert.deepEqual(await node(), { text: "same", runs: [{ text: "same" }] });
});

test("wired text ignores the runs: the transform is told which slots are wired", () => {
	const source = { id: "src", schema: {}, inputs: {}, outputs: { value: { kind: "string" } }, transform: () => ({ value: "wired" }) };
	const base = { nodes: { s: { component: "src", data: {} }, t: { component: "text", data: { text: "own", runs: [{ text: "own", weight: 700 }] } } }, edges: {}, variables: {}, functions: {} };
	const mark = (document) => evaluate(document, { src: source, text }).t;
	const free = mark(base);
	assert.deepEqual(free.wired, []);
	assert.ok(free.outputs.marks[0].runs);
	for (const edge of [{ from: { node: "s", output: "value" }, to: { node: "t", input: "text" }, order: "a0" }, { from: { node: "s", output: "value" }, to: { node: "t", input: "text" }, reference: true, order: "a0" }]) {
		const result = mark({ ...base, edges: { e: edge } });
		assert.deepEqual(result.wired, ["text"]);
		assert.equal(result.outputs.marks[0].text, "wired");
		assert.equal("runs" in result.outputs.marks[0], false);
	}
});
