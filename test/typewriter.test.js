import { test } from "node:test";
import assert from "node:assert/strict";
import * as typewriter from "../components/typewriter/typewriter.js";

const type = (progress, extra = {}) => typewriter.transform({ text: "HAPPY\nHOLIDAYS", progress, ...extra }, { cursor: "" });

test("progress types the text in, spaces and newlines taking their turn", () => {
	assert.deepEqual(type(0), { text: "", count: 0 });
	assert.deepEqual(type(5 / 14), { text: "HAPPY", count: 5 });
	assert.deepEqual(type(6 / 14), { text: "HAPPY\n", count: 6 });
	assert.deepEqual(type(1), { text: "HAPPY\nHOLIDAYS", count: 14 });
	assert.equal(type(2).text, "HAPPY\nHOLIDAYS");
});

test("the cursor shows only while typing", () => {
	assert.equal(type(0, { cursor: "|" }).text, "");
	assert.equal(type(0.5, { cursor: "|" }).text, "HAPPY\nH|");
	assert.equal(type(1, { cursor: "|" }).text, "HAPPY\nHOLIDAYS");
});

test("irregularity changes the rhythm, not the start or end", () => {
	const at = (progress, seed = 1) => type(progress, { irregularity: 1, seed }).count;
	assert.equal(at(0), 0);
	assert.equal(at(1), 14);
	const counts = Array.from({ length: 101 }, (_, i) => at(i / 100));
	counts.slice(1).forEach((count, i) => assert.ok(count >= counts[i], "never untypes as progress rises"));
	const even = Array.from({ length: 101 }, (_, i) => type(i / 100).count);
	assert.notDeepEqual(counts, even);
	assert.deepEqual(counts, Array.from({ length: 101 }, (_, i) => at(i / 100)), "repeatable");
	assert.notDeepEqual(counts, Array.from({ length: 101 }, (_, i) => at(i / 100, 2)), "another seed, another rhythm");
});
