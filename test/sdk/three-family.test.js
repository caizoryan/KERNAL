// The 3D components retain flat outputs and share stable artwork across Clock ticks.
import "../../scripts/core-imports.js";
import test from "node:test";
import assert from "node:assert/strict";
const sheet = await import("../../components/core/accordion/accordion.js");
const fan = await import("../../components/core/radial-accordion/radial-accordion.js");
const ribbon = await import("../../components/core/ribbon/ribbon.js");
const type = await import("../../components/core/wraptype/wraptype.js");
const { stableMarks } = await import("../../sdk/three.js");
const defaults = (m) => Object.fromEntries(Object.entries(m.schema).map(([name, field]) => [name, field.default]));

test("3D components evaluate without a browser", () => {
	const a = sheet.transform(defaults(sheet), {}, {});
	assert.equal(a.panels, 6);
	assert.ok(a.span > 0);
	assert.equal(fan.transform(defaults(fan), {}, {}).panels, 12);
	assert.equal(ribbon.transform(defaults(ribbon), {}, {}).marks.length, 0);
	assert.deepEqual(type.transform(defaults(type), {}, {}).marks, []);
});

test("equivalent artwork keeps its texture identity, including bitmap sources", () => {
	const slot = {}, source = { width: 10, height: 10 };
	const first = stableMarks(slot, [{ type: "image", source }]);
	assert.equal(stableMarks(slot, [{ type: "image", source }]), first);
	assert.notEqual(stableMarks(slot, [{ type: "image", source: { width: 10, height: 10 } }]), first);
});
