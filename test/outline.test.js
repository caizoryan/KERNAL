// The Outline's model: what feeds a Frame, grouped and sorted, on small hand-built Documents.

import { test } from "node:test";
import assert from "node:assert/strict";
import { outline } from "../core/outline.js";

const fields = (...names) => Object.fromEntries(names.map((name) => [name, { kind: "number", default: 0 }]));
const kit = {
	frame: { id: "frame", schema: fields("width", "height"), inputs: { marks: { collect: true } }, outputs: {} },
	circle: { id: "circle", schema: { ...fields("x", "y", "r"), secret: { kind: "number", hidden: true } }, inputs: {}, outputs: { marks: {} } },
	colour: { id: "colour", schema: fields("hue"), inputs: {}, outputs: { value: {} } },
	union: { id: "union", schema: {}, inputs: "ANY", outputs: { marks: {} } },
	"create-variable": { id: "create-variable", relation: "variable-writer", schema: { name: { kind: "string" } }, inputs: { value: {} }, outputs: {} },
	"read-variable": { id: "read-variable", relation: "variable-reader", schema: { name: { kind: "string" } }, inputs: {}, outputs: { value: {} } },
	"create-function": { id: "create-function", relation: "function-entry", schema: { name: { kind: "string" } }, inputs: {}, outputs: {} },
	"apply-function": { id: "apply-function", relation: "function-call", schema: { name: { kind: "string" } }, inputs: "ANY", outputs: {} },
	return: { id: "return", relation: "function-return", schema: {}, inputs: "ANY", outputs: {} },
};
const node = (component, data = {}) => ({ component, x: 0, y: 0, data });
const edge = (from, to, more = {}) => ({ from: { node: from, output: "marks" }, to: { node: to, input: "marks" }, ...more });
const doc = (nodes, edges = {}) => ({ nodes, edges, variables: {}, functions: {} });

const ids = (groups) => groups.flatMap((group) => group.nodes.map((row) => row.id));
const shape = (groups) => groups.map((group) => [group.label, group.nodes.map((row) => row.id)]);

// hue → dot → both → page → after, with ring also feeding both; lone feeds only the other Frame.
const simple = doc(
	{ page: node("frame"), other: node("frame"), both: node("union"), dot: node("circle"), ring: node("circle"), hue: node("colour"), lone: node("circle"), after: node("union") },
	{ a: edge("hue", "dot"), b: edge("dot", "both"), c: edge("ring", "both"), d: edge("both", "page"), e: edge("lone", "other"), f: edge("page", "after") }
);

test("lists the Frame and everything upstream of it, nothing downstream or feeding only another Frame", () => {
	assert.deepEqual(ids(outline(simple, kit, "page")).sort(), ["both", "dot", "hue", "page", "ring"]);
});

test("no Spotlight, a missing node, or a node that is no Frame gives no groups", () => {
	assert.deepEqual(outline(simple, kit, null), []);
	assert.deepEqual(outline(simple, kit, "gone"), []);
	assert.deepEqual(outline(simple, kit, "dot"), []);
});

test("a row carries its component, its steps from the Frame and its count of visible fields", () => {
	const rows = Object.fromEntries(outline(simple, kit, "page").flatMap((group) => group.nodes.map((row) => [row.id, row])));
	assert.deepEqual(rows.page, { id: "page", component: "frame", steps: 0, fields: 2 });
	assert.deepEqual(rows.dot, { id: "dot", component: "circle", steps: 2, fields: 3 }); // `secret` is hidden
	assert.deepEqual(rows.both, { id: "both", component: "union", steps: 1, fields: 0 });
});

test("steps is the shortest way to the Frame when a node reaches it two ways", () => {
	const two = doc({ page: node("frame"), both: node("union"), dot: node("circle") }, { a: edge("dot", "both"), b: edge("both", "page"), c: edge("dot", "page") });
	assert.equal(outline(two, kit, "page").flatMap((group) => group.nodes).find((row) => row.id === "dot").steps, 1);
});

test("a muted edge is not followed", () => {
	const muted = doc({ page: node("frame"), dot: node("circle"), ring: node("circle") }, { a: edge("dot", "page"), b: edge("ring", "page", { muted: true }) });
	assert.deepEqual(ids(outline(muted, kit, "page")).sort(), ["dot", "page"]);
});

test("a Reference is followed, a broken one is not", () => {
	const referenced = doc({ page: node("frame"), dot: node("circle") }, { a: edge("dot", "page", { reference: true }), b: edge("gone", "page", { reference: true }) });
	assert.deepEqual(ids(outline(referenced, kit, "page")).sort(), ["dot", "page"]);
});

test("a Variable is followed from its reader to its writer and on upstream", () => {
	const wireless = doc(
		{ page: node("frame"), read: node("read-variable", { name: "ink" }), write: node("create-variable", { name: "ink" }), hue: node("colour"), unread: node("create-variable", { name: "spare" }) },
		{ a: { from: { node: "read", output: "value" }, to: { node: "page", input: "marks" } }, b: { from: { node: "hue", output: "value" }, to: { node: "write", input: "value" } } }
	);
	assert.deepEqual(ids(outline(wireless, kit, "page")).sort(), ["hue", "page", "read", "write"]);
});

test("a Reference from a Variable leads to its writer", () => {
	const wireless = doc(
		{ page: node("frame"), write: node("create-variable", { name: "ink" }), hue: node("colour") },
		{ a: { from: { variable: "ink" }, to: { node: "page", input: "marks" }, reference: true }, b: { from: { node: "hue", output: "value" }, to: { node: "write", input: "value" } } }
	);
	assert.deepEqual(ids(outline(wireless, kit, "page")).sort(), ["hue", "page", "write"]);
});

test("the body of a called Function is listed, with what feeds it from outside", () => {
	const called = doc(
		{ page: node("frame"), call: node("apply-function", { name: "blob" }), entry: node("create-function", { name: "blob" }), body: node("union"), out: node("return"), hue: node("colour"), unused: node("create-function", { name: "never" }) },
		{
			a: { from: { node: "call", output: "value" }, to: { node: "page", input: "marks" } },
			b: edge("entry", "body"),
			c: edge("body", "out"),
			d: edge("hue", "body"),
		}
	);
	assert.deepEqual(ids(outline(called, kit, "page")).sort(), ["body", "call", "entry", "hue", "out", "page"]);
});

test("grouped by Component and sorted by fields: most fields first, field-less last, ties by name", () => {
	assert.deepEqual(shape(outline(simple, kit, "page")), [
		["circle", ["dot", "ring"]],
		["frame", ["page"]],
		["colour", ["hue"]],
		["union", ["both"]],
	]);
});

test("sorted by name: rows and groups A to Z", () => {
	assert.deepEqual(shape(outline(simple, kit, "page", { sortBy: "name" })), [
		["union", ["both"]],
		["circle", ["dot", "ring"]],
		["colour", ["hue"]],
		["frame", ["page"]],
	]);
});

test("sorted by nearness: fewest steps from the Frame first", () => {
	assert.deepEqual(shape(outline(simple, kit, "page", { sortBy: "steps" })), [
		["frame", ["page"]],
		["union", ["both"]],
		["circle", ["dot", "ring"]],
		["colour", ["hue"]],
	]);
});

test("grouped by steps from the Frame", () => {
	assert.deepEqual(shape(outline(simple, kit, "page", { groupBy: "steps", sortBy: "steps" })), [
		["the Frame", ["page"]],
		["1 step away", ["both"]],
		["2 steps away", ["dot", "ring"]],
		["3 steps away", ["hue"]],
	]);
	assert.deepEqual(outline(simple, kit, "page", { groupBy: "steps" }).map((group) => group.key).sort(), ["0", "1", "2", "3"]);
});

test("an unknown grouping or sort falls back to the defaults", () => {
	assert.deepEqual(outline(simple, kit, "page", { groupBy: "nope", sortBy: "nope" }), outline(simple, kit, "page"));
});

test("a Frame named with its owner (core/frame) has an Outline", () => {
	const owned = Object.fromEntries(Object.entries(kit).map(([name, component]) => [`core/${name}`, component]));
	const document = doc({ f: node("core/frame"), c: node("core/circle") }, { e: edge("c", "f") });
	assert.deepEqual(ids(outline(document, owned, "f")).sort(), ["c", "f"]);
});
