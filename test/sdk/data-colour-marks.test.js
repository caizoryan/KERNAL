import { test } from "node:test";
import assert from "node:assert/strict";
import "../../scripts/core-imports.js";
const slider = await import("../../components/core/slider2D/slider2D.js");
const dimension = await import("../../components/core/dimension/dimension.js");
const speech = await import("../../components/core/speech-bubble/speech-bubble.js");
const dust = await import("../../components/core/dust/dust.js");
const recolour = await import("../../components/core/recolour/recolour.js");
const tiny = await import("../../components/core/tiny-stroke/tiny-stroke.js");

test("point outputs route edits to the stored point and clamp its range", () => {
 const data = { point: { x: 20, y: 30 }, xMin: 0, xMax: 100 };
 const inputs = { ...data };
 assert.deepEqual(slider.editOutput("x", 120, { data, inputs, wired: [], stored: data }), { input: "point", part: "x", base: data.point, value: 100 });
 assert.deepEqual(slider.editOutput("x", 120, { data, inputs, wired: ["x"], stored: data }), { input: "x", value: 120 });
});

test("dimension and bubble supply selectable handles around their geometry", () => {
 const values = { x: 10, y: 20, width: 100, height: 60, cornerRadius: 10, pointerAt: .5, pointerWidth: 20, pointerLength: 15, pointerSkew: 0, fill: "red" };
 const box = dimension.transform(values, {}, { wired: [] });
 assert.equal(dimension.handle(values, {}, box).hit({ x: 20, y: 30 }), true);
 const bubble = speech.transform(values, { direction: "down" });
 assert.equal(speech.handle(values, {}, bubble).hit({ x: 20, y: 30 }), true);
 assert.match(bubble.d, /75/);
});

test("dust is deterministic and clipped to its area", () => {
 const data = Object.fromEntries(Object.entries(dust.schema).map(([k, v]) => [k, v.default]));
 const inputs = { area: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }], count: 100, progress: 1, seed: 7, size: 1, opacity: 1, fill: "black" };
 Object.assign(data, { x: 0, y: 0, width: 100, height: 100 });
 const a = dust.transform(inputs, data); assert.ok(a.count > 0); assert.deepEqual(a, dust.transform(inputs, data));
 assert.ok(a.marks.every(({ x, y }) => x >= 0 && x <= 100 && y >= 0 && y <= 100));
});

test("recolour preserves nested geometry and freehand taps become visible dots", () => {
 const out = recolour.transform({ marks: [{ type: "group", marks: [{ type: "rect", x: 3, y: 4, width: 5, height: 6 }] }], fill: ["red"], stroke: ["blue"], strokeWeight: 2 }, { colourOrder: "ordered" });
 assert.equal(out.marks[0].marks[0].fill, "red"); assert.equal(out.marks[0].marks[0].x, 3);
 assert.deepEqual(tiny.strokeMark({ points: [[4, 5]], stroke: "black", strokeWeight: 2 }, 10, 20).points, [{ x: 14, y: 25 }, { x: 14, y: 25 }]);
});
