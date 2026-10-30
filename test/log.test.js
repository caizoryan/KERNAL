import { test } from "node:test";
import assert from "node:assert/strict";
import * as log from "../components/log/log.js";

test("log passes its first wired value on", () => {
	assert.deepEqual(log.transform({ value: [{ x: 1 }, 2] }), { value: { x: 1 } });
	assert.deepEqual(log.transform({ value: [] }), { value: undefined });
});

test("log shows numbers to two places, strings as they are, the rest as indented JSON", () => {
	assert.equal(log.format(1.23456), "1.23");
	assert.equal(log.format("M0 0L1 1"), "M0 0L1 1");
	assert.equal(log.format({ x: 1.005, y: [2] }), '{\n  "x": 1,\n  "y": [\n    2\n  ]\n}');
	assert.equal(log.format(undefined), "undefined");
	assert.match(log.format("a".repeat(5000)), /… 1000 more characters$/);
});
