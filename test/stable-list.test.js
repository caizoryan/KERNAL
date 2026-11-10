import { test } from "node:test";
import assert from "node:assert/strict";
import { sameList, stableList } from "../core/stable-list.js";

test("same members in the same order are the same list", () => {
	assert.equal(sameList(["a", "b"], ["a", "b"]), true);
	assert.equal(sameList([], []), true);
});
test("a different member, order or length is a different list", () => {
	assert.equal(sameList(["a", "b"], ["b", "a"]), false);
	assert.equal(sameList(["a"], ["a", "b"]), false);
	assert.equal(sameList(["a", "b"], ["a", "c"]), false);
});
test("stableList keeps the previous array while nothing was added, removed or reordered", () => {
	const previous = ["a", "b"];
	assert.equal(stableList(previous, Object.keys({ a: 1, b: 2 })), previous);
	const next = ["a", "b", "c"];
	assert.equal(stableList(previous, next), next);
	assert.equal(stableList(undefined, next), next);
});
