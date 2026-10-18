import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as fold from "../components/fold/fold.js";

test("fold evaluation reflects the lower panel and leaves the saved fold lines untouched", () => {
	const document = { nodes: { f: { component: "fold", data: { lines: [[10, 10]], width: 20, height: 30 } } }, edges: {} };
	const before = structuredClone(document);
	const result = evaluate(document, { fold }).f;
	assert.equal(result.error, undefined);
	assert.deepEqual(
		result.outputs.marks.map((m) => m.points),
		[
			[
				{ x: 0, y: 10 },
				{ x: 20, y: 10 },
				{ x: 20, y: 20 },
				{ x: 0, y: 20 },
			],
			[
				{ x: 0, y: 20 },
				{ x: 20, y: 20 },
				{ x: 20, y: 0 },
				{ x: 0, y: 0 },
			],
		]
	);
	assert.deepEqual(document, before);
});
