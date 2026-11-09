import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import { colourUniforms, radians } from "../components/shader/effect.js";
import * as glow from "../components/glow/glow.js";
import * as refraction from "../components/refraction/refraction.js";
import * as depth from "../components/depth/depth.js";
import * as glass from "../components/glass/glass.js";
import * as blend from "../components/blend/blend.js";
import * as motionBlur from "../components/motion-blur/motion-blur.js";
import * as chromatic from "../components/chromatic/chromatic.js";
import * as roughEdge from "../components/rough-edge/rough-edge.js";

const effects = { glow, refraction, depth, glass, blend, "motion-blur": motionBlur, chromatic, "rough-edge": roughEdge };
const defaults = (component) => Object.fromEntries(Object.entries(component.schema).map(([key, field]) => [key, field.default]));

for (const [id, component] of Object.entries(effects)) {
	test(`a ${id} node outputs no marks where there is no WebGL`, () => {
		const document = { nodes: { e: { component: id, data: {} } }, edges: {} };
		const { e } = evaluate(document, effects);
		assert.equal(e.error, undefined);
		assert.deepEqual(e.outputs.marks, []);
	});

	test(`every ${id} uniform is a number`, () => {
		const values = defaults(component);
		for (const [name, value] of Object.entries(component.uniforms({ ...values, marks: [] }, values))) {
			assert.equal(typeof value, "number", name);
			assert.ok(Number.isFinite(value), name);
		}
	});
}

test("a colour becomes three 0–1 uniforms, white when it does not parse", () => {
	assert.deepEqual(colourUniforms("uTint", "#ff8000"), { uTintR: 1, uTintG: 128 / 255, uTintB: 0 });
	assert.deepEqual(colourUniforms("uTint", null), { uTintR: 1, uTintG: 1, uTintB: 1 });
	assert.equal(radians(180), Math.PI);
});

test("distances in points become pixels at the effect's resolution", () => {
	const values = { ...defaults(glow), radius: 40 };
	assert.equal(glow.uniforms(values, { ...values, resolution: 0.5 }).uRadius, 20);
	const glassValues = { ...defaults(glass), frost: 10, bevel: 30 };
	const pixels = glass.uniforms(glassValues, { ...glassValues, resolution: 2 });
	assert.equal(pixels.uFrost, 20);
	assert.equal(pixels.uBevel, 60);
});

test("a refraction smears from the middle of the area until its origin is set", () => {
	const values = { ...defaults(refraction), width: 400, height: 200 };
	const middle = refraction.uniforms(values, { resolution: 1 });
	assert.deepEqual([middle.uOriginX, middle.uOriginY], [200, 100]);
	const set = refraction.uniforms({ ...values, originX: 0, originY: 10 }, { resolution: 1 });
	assert.deepEqual([set.uOriginX, set.uOriginY], [0, 10], "zero is a place, not unset");
});

test("a depth reads its map only when one is wired, and glass covers the whole area until shapes are", () => {
	const depthValues = defaults(depth);
	assert.equal(depth.uniforms({ ...depthValues, depth: [] }, depthValues).uMapped, 0);
	assert.equal(depth.uniforms({ ...depthValues, depth: [[{ type: "rect" }]] }, depthValues).uMapped, 1);
	const glassValues = defaults(glass);
	assert.equal(glass.uniforms({ ...glassValues, shape: [] }, glassValues).uShaped, 0);
	assert.equal(glass.uniforms({ ...glassValues, shape: [[{ type: "rect" }]] }, glassValues).uShaped, 1);
});

test("a blend names its mode to the shader by its place in the list", () => {
	const values = defaults(blend);
	assert.equal(blend.uniforms(values, { ...values, mode: "normal" }).uMode, 0);
	assert.equal(blend.uniforms(values, { ...values, mode: "screen" }).uMode, blend.MODES.indexOf("screen"));
	assert.equal(blend.uniforms(values, { ...values, mode: "add" }).uMode, blend.MODES.length - 1);
});

test("a motion blur trails behind the movement or smears both ways", () => {
	const values = { ...defaults(motionBlur), distance: 100 };
	assert.equal(motionBlur.uniforms(values, { ...values, align: "trail", resolution: 0.5 }).uTrail, 1);
	const centred = motionBlur.uniforms(values, { ...values, align: "centre", resolution: 0.5 });
	assert.equal(centred.uTrail, 0);
	assert.equal(centred.uDistance, 50);
});

test("a chromatic aberration slips from the middle of the area until its origin is set", () => {
	const values = { ...defaults(chromatic), width: 400, height: 200, amount: 3 };
	const middle = chromatic.uniforms(values, { resolution: 2 });
	assert.deepEqual([middle.uOriginX, middle.uOriginY, middle.uAmount], [400, 200, 6]);
	const set = chromatic.uniforms({ ...values, originX: 0, originY: 0 }, { resolution: 1 });
	assert.deepEqual([set.uOriginX, set.uOriginY], [0, 0], "zero is a place, not unset");
});

test("a rough edge measures in pixels at its resolution", () => {
	const values = { ...defaults(roughEdge), round: 10, roughness: 2, grain: 3 };
	const pixels = roughEdge.uniforms(values, { ...values, resolution: 2 });
	assert.deepEqual([pixels.uRound, pixels.uRoughness, pixels.uGrain], [20, 4, 6]);
});
