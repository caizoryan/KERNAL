import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction } from "./support/frozen-operations.js";
import { inputKind, searchSources, searchVariables, pickReference, escapeText } from "../core/reference-search.js";
import { orderedEdges } from "../core/edge-order.js";
import * as number from "../components/number/number.js";
import * as circle from "../components/circle/circle.js";
import * as add from "../components/add/add.js";

const components = { number, circle, add };
const node = (component, data = {}) => ({ component, x: 0, y: 0, data });
const document = () => ({
	nodes: {
		radius: node("number", { value: 4 }),
		width: node("number", { value: 9 }),
		sum: node("add"),
		c: node("circle", { x: 0, y: 0, radius: 1 }),
	},
	edges: { old: { from: { node: "width", output: "value" }, to: { node: "c", input: "radius" } } },
	variables: {},
	functions: {},
});
const target = { node: "c", input: "radius" };

test("the input's kind comes from the component's declared input", () => {
	assert.equal(inputKind(document(), components, target), "number");
	assert.equal(inputKind(document(), components, { node: "c", input: "nothing" }), undefined);
});

test("nodes are matched by id, and only those with an output of the input's kind are offered", () => {
	const ids = (query) => searchSources(document(), components, target, query).map((result) => result.id);
	assert.deepEqual(ids(""), ["radius", "width", "sum"]);
	assert.deepEqual(ids("RAD"), ["radius"]);
	assert.deepEqual(ids("zzz"), []);
	// no node outputs a colour
	assert.deepEqual(searchSources(document(), components, { node: "c", input: "fill" }, ""), []);
});

test("the node itself is never offered to its own input", () => {
	const ids = searchSources(document(), components, { node: "sum", input: "amount" }, "").map((result) => result.id);
	assert.deepEqual(ids, ["radius", "width"]);
});

test("a node comes with its outputs of the input's kind, narrowed by what follows the dot", () => {
	const [result] = searchSources(document(), components, target, "radius");
	assert.deepEqual(result.outputs, ["value"]);
	assert.deepEqual(searchSources(document(), components, target, "radius.val").map((r) => r.id), ["radius"]);
	assert.deepEqual(searchSources(document(), components, target, "radius.zzz"), []);
});

test("picking an output is one Transaction: a Reference replacing the input's edge", () => {
	const doc = document();
	const edit = pickReference(doc, target, { node: "radius", output: "value" }, { id: "new" });
	const after = applyTransaction(doc, edit);
	assert.equal("old" in after.edges, false);
	assert.deepEqual(after.edges.new, { from: { node: "radius", output: "value" }, to: target, reference: true, order: "V" });
});

test("picking where nothing was wired only adds the Reference", () => {
	const doc = document();
	delete doc.edges.old;
	const edit = pickReference(doc, target, { node: "radius", output: "value" }, { id: "new" });
	assert.equal(edit.operations.length, 1);
});

test("picking the source already wired by a drawn edge turns it into the Reference", () => {
	const doc = document();
	const after = applyTransaction(doc, pickReference(doc, target, { node: "width", output: "value" }, { id: "new" }));
	assert.deepEqual(Object.keys(after.edges), ["new"]);
	assert.equal(after.edges.new.reference, true);
});

test("a row of a collecting input replaces only its own edge", () => {
	const doc = document();
	doc.edges.other = { from: { node: "radius", output: "value" }, to: { node: "c", input: "radius" } };
	const after = applyTransaction(doc, pickReference(doc, target, { node: "sum", output: "value" }, { id: "new", replacing: ["old"] }));
	assert.deepEqual(Object.keys(after.edges).sort(), ["new", "other"]);
});

test("Escape puts '@' and the query back into the text at the caret", () => {
	assert.deepEqual(escapeText("ab", 1, "wood"), { text: "a@woodb", caret: 6 });
	assert.deepEqual(escapeText("", 0, ""), { text: "@", caret: 1 });
});

test("replacing one row's edge of a collecting input keeps its place in the order", () => {
	const doc = document();
	doc.edges = {
		first: { from: { node: "width", output: "value" }, to: { node: "sum", input: "value" } },
		second: { from: { node: "radius", output: "value" }, to: { node: "sum", input: "value" } },
		third: { from: { node: "width", output: "value" }, to: { node: "sum", input: "value" } },
		elsewhere: { from: { node: "width", output: "value" }, to: { node: "c", input: "radius" } },
	};
	const after = applyTransaction(doc, pickReference(doc, { node: "sum", input: "value" }, { node: "radius", output: "value" }, { id: "new", replacing: ["second"] }));
	assert.deepEqual(orderedEdges(after.edges).filter(([, edge]) => edge.to.node === "sum").map(([id]) => id), ["first", "new", "third"]);
	assert.equal(after.edges.third.to.input, "value");
});

const variableDocument = () => {
	const doc = document();
	doc.nodes.size = node("create-variable", { name: "armSpan" });
	doc.nodes.marksVar = node("create-variable", { name: "outline" });
	doc.nodes.free = node("create-variable", { name: "free" });
	doc.nodes.unnamed = node("create-variable", { name: "" });
	doc.edges.w1 = { from: { node: "radius", output: "value" }, to: { node: "size", input: "value" } };
	doc.edges.w2 = { from: { node: "c", output: "marks" }, to: { node: "marksVar", input: "value" } };
	return doc;
};
const withVariables = { ...components, "create-variable": await import("../components/create-variable.js") };

test("Variables are matched by name, and only those carrying the input's kind are offered", () => {
	const names = (query) => searchVariables(variableDocument(), withVariables, target, query).map((result) => result.name);
	assert.deepEqual(names(""), ["armSpan", "free"]);
	assert.deepEqual(names("SPAN"), ["armSpan"]);
	assert.deepEqual(names("outline"), []);
});

test("a dot in the query makes it a node search, so no Variable is listed", () => {
	assert.deepEqual(searchVariables(variableDocument(), withVariables, target, "arm.x"), []);
});

test("picking a Variable is one Transaction: a Reference from { variable } replacing the input's edge", () => {
	const doc = variableDocument();
	const after = applyTransaction(doc, pickReference(doc, target, { variable: "armSpan" }, { id: "new" }));
	assert.equal("old" in after.edges, false);
	assert.deepEqual(after.edges.new, { from: { variable: "armSpan" }, to: target, reference: true, order: "V" });
});
