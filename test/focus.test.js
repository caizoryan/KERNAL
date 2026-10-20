import test from "node:test";
import assert from "node:assert/strict";
import { FOCUS, focusSet } from "../core/focus.js";

// colour → shape → group → frame, with a second shape feeding the group, and the frame feeding an export.
const edge = (from, to) => ({ from: { node: from, output: "out" }, to: { node: to, input: "in" } });
const document = {
	nodes: { colour: {}, shape: {}, other: {}, group: {}, frame: {}, export: {}, loose: {} },
	edges: { a: edge("colour", "shape"), b: edge("shape", "group"), c: edge("other", "group"), d: edge("group", "frame"), e: edge("frame", "export") },
};
const sorted = (set) => (set === null ? null : [...set].sort());

test("focus 0 shows everything", () => {
	assert.equal(focusSet(document, ["frame"], 0), null);
});

test("with nothing selected every focus shows everything", () => {
	for (let focus = 0; focus < FOCUS.length; focus++) assert.equal(focusSet(document, [], focus), null);
});

test("focus 1: everything linked to the selection, upstream and downstream, directly or not", () => {
	assert.deepEqual(sorted(focusSet(document, ["shape"], 1)), ["colour", "export", "frame", "group", "shape"]);
});

test("focus 2: only nodes one connection away, either way", () => {
	assert.deepEqual(sorted(focusSet(document, ["group"], 2)), ["frame", "group", "other", "shape"]);
});

test("focus 3: the selection alone", () => {
	assert.deepEqual(sorted(focusSet(document, ["group", "loose"], 3)), ["group", "loose"]);
});

test("edges to deleted nodes are ignored", () => {
	const broken = { nodes: { a: {} }, edges: { x: edge("gone", "a") } };
	assert.deepEqual(sorted(focusSet(broken, ["a"], 1)), ["a"]);
});
