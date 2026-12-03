// Core fold and ghost preserve their visible outputs and input ownership.
import "../../scripts/core-imports.js";
import test from "node:test";
import assert from "node:assert/strict";
const fold = await import("../../components/core/fold/fold.js");
const ghost = await import("../../components/core/ghost/ghost.js");

const defaults = (schema) => Object.fromEntries(Object.entries(schema).map(([name, field]) => [name, structuredClone(field.default)]));

test("fold reflects successive sections and returns independent line data", () => {
	const p = { ...defaults(fold.schema), x: 10, y: 20, width: 80, height: 100, lines: [[25, 25]], bounding: 1 };
	const result = fold.transform(p);
	assert.deepEqual(result.marks[0].points, [{ x: 10, y: 70 }, { x: 90, y: 70 }, { x: 90, y: 95 }, { x: 10, y: 95 }]);
	assert.deepEqual(result.marks[1].points, [{ x: 10, y: 45 }, { x: 90, y: 45 }, { x: 90, y: -30 }, { x: 10, y: -30 }].map(({x, y}) => ({x, y: y + 50})));
	assert.equal(result.marks[2].height, 75);
	result.letter.lines[0][0] = 99;
	assert.equal(p.lines[0][0], 25);
});

test("ghost outputs paragraph and faded residue marks", () => {
	const p = { ...defaults(ghost.schema), paragraphs: [{ text: "Hello", x: 1, y: 2, width: 20, height: 30 }], residue: [{ text: "Hello", x: 3, y: 4, decayed: 0.25 }] };
	const result = ghost.transform(p);
	assert.equal(result.marks[0].fontFamily, "Times New Roman");
	assert.equal(result.marks[1].opacity, 0.75);
	assert.equal(result.marks[1].fontFamily, "Hermit");
});
