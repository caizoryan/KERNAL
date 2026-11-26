// Dropping a connection short of a node, aimed at it (/core/connect-target.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_RAY, aimedInput, aimedNode, rayTarget } from "../core/connect-target.js";

const origin = { x: 0, y: 50 };
const near = { id: "near", x: 200, y: 0, width: 100, height: 100 };
const far = { id: "far", x: 500, y: 0, width: 100, height: 100 };
const below = { id: "below", x: 200, y: 300, width: 100, height: 100 };

test("the ray picks the first node it enters, however short of it the drag stops", () => {
	assert.equal(rayTarget(origin, { x: 40, y: 50 }, [far, near, below]), "near");
	assert.equal(rayTarget(origin, { x: 40, y: 110 }, [far, near, below]), "below");
});

test("nodes behind the drag, beside it or around its start don't count", () => {
	assert.equal(rayTarget(origin, { x: -40, y: 50 }, [near]), null);
	assert.equal(rayTarget(origin, { x: 40, y: 0 }, [near]), null, "aimed above it");
	assert.equal(rayTarget({ x: 250, y: 50 }, { x: 300, y: 50 }, [near]), null, "starting inside it");
	assert.equal(rayTarget(origin, origin, [near]), null);
});

test("the node under the pointer wins over the ray, and short drags guess nothing", () => {
	assert.equal(aimedNode(origin, { x: 250, y: 350 }, [near, below]), "below");
	assert.equal(aimedNode(origin, { x: MIN_RAY - 1, y: 50 }, [near]), null);
	assert.equal(aimedNode(origin, { x: MIN_RAY + 1, y: 50 }, [near]), "near");
});

const frame = [
	{ name: "marks", kind: "marks", point: { x: 0, y: 10 } },
	{ name: "width", kind: "number", point: { x: 0, y: 20 } },
	{ name: "height", kind: "number", point: { x: 0, y: 30 } },
];

test("marks aimed at a Frame go into its one marks input", () => {
	assert.deepEqual(aimedInput({ output: "marks", kind: "marks" }, frame, { x: 0, y: 30 }), { input: "marks" });
});

test("with several inputs that fit, the one named like the output, else the nearest", () => {
	assert.deepEqual(aimedInput({ output: "height", kind: "number" }, frame, { x: 0, y: 0 }), { input: "height" });
	assert.deepEqual(aimedInput({ output: "value", kind: "number" }, frame, { x: 0, y: 21 }), { input: "width" });
	assert.deepEqual(aimedInput({ output: "value", kind: "number" }, frame, { x: 0, y: 29 }), { input: "height" });
});

test("no input of the output's kind connects nothing; an undeclared kind fits any", () => {
	assert.equal(aimedInput({ output: "fill", kind: "colour" }, frame, { x: 0, y: 0 }), null);
	assert.deepEqual(aimedInput({ output: "x", kind: undefined }, frame.slice(0, 1), { x: 0, y: 0 }), { input: "marks" });
	assert.deepEqual(aimedInput({ output: "x", kind: "number" }, [{ name: undefined }], { x: 0, y: 0 }), { input: undefined }, "a node whose inputs aren't fixed");
});
