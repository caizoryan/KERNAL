import { test } from "node:test";
import assert from "node:assert/strict";
import { manifestOf, checkManifest } from "../../engine/component-manifest.js";

const good = { schema: { amount: { kind: "number" } }, inputs: {}, outputs: { value: { kind: "number" } }, handles: false, time: true };

test("manifestOf reads a module's exports, defaulting what it does not export", () => {
	assert.deepEqual(manifestOf({ outputs: good.outputs, schema: good.schema, time: 1, handles: () => [] }), { ...good, handles: true });
	assert.deepEqual(manifestOf({}), { schema: {}, inputs: {}, outputs: {}, handles: false, time: false });
});

test("checkManifest accepts a manifest and refuses what is not one", () => {
	assert.equal(checkManifest(good), good);
	for (const bad of [null, [], { ...good, schema: [] }, { ...good, inputs: undefined }, { ...good, handles: "yes" }, { ...good, time: undefined }, { ...good, extra: 1 }, { ...good, schema: { a: 1n } }]) {
		assert.throws(() => checkManifest(bad), /manifest|object/);
	}
});
