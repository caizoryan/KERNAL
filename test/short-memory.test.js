import { test } from "node:test";
import assert from "node:assert/strict";
import { createShortMemory } from "../worker/short-memory.js";

test("an answer is remembered until its time is up, then forgotten", () => {
	let time = 0;
	const memory = createShortMemory({ ttl: 60_000, now: () => time });
	memory.set("key", "account");
	time = 59_999;
	assert.equal(memory.get("key"), "account");
	time = 60_000;
	assert.equal(memory.get("key"), undefined, "a revoked key is seen at the latest after the ttl");
	assert.equal(memory.size, 0);
});

test("clear forgets everything at once, and the oldest go first past the bound", () => {
	const memory = createShortMemory({ ttl: 1000, max: 2 });
	memory.set("a", 1);
	memory.set("b", 2);
	memory.set("c", 3);
	assert.deepEqual(["a", "b", "c"].map((key) => memory.get(key)), [undefined, 2, 3]);
	memory.clear();
	assert.equal(memory.get("b"), undefined);
});
