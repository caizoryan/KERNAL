import { test } from "node:test";
import assert from "node:assert/strict";
import * as split from "../components/split.js";
import * as join from "../components/join.js";
import * as item from "../components/item.js";
import * as replace from "../components/replace.js";
import * as caseComponent from "../components/case.js";
import * as slice from "../components/slice.js";
import { evaluate } from "../core/evaluate.js";

const components = { split, join, item, replace, case: caseComponent, slice };
const run = (component, data) => evaluate({ nodes: { n: { component, data } }, edges: {} }, components).n;

test("split cuts text into parts and counts them", () => {
	assert.deepEqual(run("split", { text: "a, b,c" }).outputs, { parts: ["a", "b", "c"], count: 3, first: "a", last: "c" });
	assert.deepEqual(run("split", { text: "a. b.", separator: ".", trim: "no" }).outputs.parts, ["a", " b", ""]);
	assert.equal(run("split", { text: "a..b", separator: ".", empty: "drop" }).outputs.count, 2);
	assert.deepEqual(run("split", { text: "one\ntwo", separator: "\\n" }).outputs.parts, ["one", "two"]);
	assert.deepEqual(run("split", { text: "hi👋", separator: "" }).outputs.parts, ["h", "i", "👋"]);
	assert.deepEqual(run("split", { text: "" }).outputs, { parts: [], count: 0, first: "", last: "" });
});

test("split feeds join and item", () => {
	const doc = {
		nodes: {
			s: { component: "split", data: { text: "x y z", separator: " " } },
			j: { component: "join", data: { separator: "-" } },
			i: { component: "item", data: { index: -1 } },
		},
		edges: {
			a: { from: { node: "s", output: "parts" }, to: { node: "j", input: "parts" } },
			b: { from: { node: "s", output: "parts" }, to: { node: "i", input: "list" } },
		},
	};
	const results = evaluate(doc, components);
	assert.deepEqual(results.j.outputs, { text: "x-y-z", count: 3 });
	assert.deepEqual(results.i.outputs, { value: "z", count: 3 });
});

test("item wraps or gives nothing past the ends", () => {
	assert.equal(run("item", { list: ["a", "b"], index: 2 }).outputs.value, undefined);
	assert.equal(run("item", { list: ["a", "b"], index: 3, wrap: "yes" }).outputs.value, "b");
});

test("replace swaps text and counts the swaps", () => {
	assert.deepEqual(run("replace", { text: "a.b.c", find: ".", with: "$" }).outputs, { text: "a$b$c", count: 2 });
	assert.deepEqual(run("replace", { text: "a.b.c", find: ".", with: "-", all: "no" }).outputs, { text: "a-b.c", count: 1 });
	assert.equal(run("replace", { text: "Cat cat", find: "cat", with: "dog", case: "ignore" }).outputs.text, "dog dog");
	assert.deepEqual(run("replace", { text: "2024-11", find: "(\\d+)-(\\d+)", with: "$2/$1", match: "regex" }).outputs, { text: "11/2024", count: 1 });
	assert.match(run("replace", { text: "x", find: "(", match: "regex" }).error, /regular expression/);
});

test("case and slice", () => {
	assert.equal(run("case", { text: "hello there", to: "upper" }).outputs.text, "HELLO THERE");
	assert.equal(run("case", { text: "hello there world", to: "title" }).outputs.text, "Hello There World");
	assert.equal(run("case", { text: "HI THERE. BYE", to: "sentence" }).outputs.text, "Hi there. Bye");
	assert.deepEqual(run("slice", { text: "publisher", start: 0, end: 3 }).outputs, { text: "pub", length: 9 });
	assert.equal(run("slice", { text: "publisher", start: -3 }).outputs.text, "her");
});
