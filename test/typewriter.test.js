import { test } from "node:test";
import assert from "node:assert/strict";
import * as typewriter from "../components/typewriter/typewriter.js";

const type = (progress, extra = {}) => typewriter.transform({ text: "HAPPY\nHOLIDAYS", progress, ...extra }, { cursor: "" });

test("progress types the text in, spaces and newlines taking their turn", () => {
	assert.deepEqual(type(0), { text: "", count: 0, typed: 0 });
	assert.deepEqual(type(5 / 14), { text: "HAPPY", count: 5, typed: 5 });
	assert.deepEqual(type(6 / 14), { text: "HAPPY\n", count: 6, typed: 6 });
	assert.deepEqual(type(1), { text: "HAPPY\nHOLIDAYS", count: 14, typed: 14 });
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

test("typed counts the next character's turn as a fraction, and appear \"typing\" shows it as its turn starts", () => {
	const halfway = type(5.5 / 14);
	assert.equal(halfway.count, 5);
	assert.ok(Math.abs(halfway.typed - 5.5) < 1e-9);
	assert.equal(halfway.text, "HAPPY", "by default a character joins once typed");
	assert.equal(type(5.5 / 14, { appear: "typing" }).text, "HAPPY\n");
	assert.equal(type(5 / 14, { appear: "typing" }).text, "HAPPY", "not before its turn starts");
	assert.equal(type(1, { appear: "typing" }).typed, 14);
	const rhythm = typewriter.transform({ text: "AB CD", progress: 0.37, irregularity: 1, seed: 3 }, {});
	assert.ok(rhythm.typed >= rhythm.count && rhythm.typed < rhythm.count + 1);
});
