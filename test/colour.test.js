import { test } from "node:test";
import assert from "node:assert/strict";
import { hslToRgb, parseColour, rgbToHsl, toHex } from "../core/colour.js";

test("hex, rgb() and hsl() colours parse; names are left to the browser", () => {
	assert.deepEqual(parseColour("#f80"), { r: 255, g: 136, b: 0 });
	assert.deepEqual(parseColour("#ff8800"), { r: 255, g: 136, b: 0 });
	assert.deepEqual(parseColour("rgb(1, 2, 3)"), { r: 1, g: 2, b: 3 });
	assert.deepEqual(parseColour("hsl(120, 100%, 50%)"), { r: 0, g: 255, b: 0 });
	assert.equal(parseColour("tomato"), null);
	assert.equal(parseColour(null), null);
});

test("rgb, hex and hsl convert back and forth", () => {
	assert.equal(toHex({ r: 255, g: 136, b: 0 }), "#ff8800");
	assert.equal(toHex({ r: 300, g: -4, b: 0.4 }), "#ff0000");
	for (const colour of [{ r: 12, g: 200, b: 99 }, { r: 255, g: 0, b: 0 }, { r: 40, g: 40, b: 40 }]) assert.deepEqual(hslToRgb(rgbToHsl(colour)), colour);
	assert.deepEqual(rgbToHsl({ r: 255, g: 255, b: 255 }), { h: 0, s: 0, l: 100 });
});
