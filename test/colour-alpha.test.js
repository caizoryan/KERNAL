import test from "node:test";
import assert from "node:assert/strict";
import { hslToHsv, hsvToHsl, hsvToRgb, parseColour, parseTyped, rgbToHsv, toHex } from "../core/colour.js";

test("colours read their alpha from hex, rgba() and hsla()", () => {
	assert.deepEqual(parseColour("#ff000080"), { r: 255, g: 0, b: 0, a: 128 / 255 });
	assert.deepEqual(parseColour("#f008"), { r: 255, g: 0, b: 0, a: 136 / 255 });
	assert.deepEqual(parseColour("#00ff00"), { r: 0, g: 255, b: 0, a: 1 });
	assert.deepEqual(parseColour("rgba(1, 2, 3, 0.25)"), { r: 1, g: 2, b: 3, a: 0.25 });
	assert.deepEqual(parseColour("rgb(1 2 3 / 50%)"), { r: 1, g: 2, b: 3, a: 0.5 });
	assert.equal(parseColour("hsla(0, 100%, 50%, 0.5)").a, 0.5);
});

test("a hex keeps its alpha digits only when the colour is not opaque", () => {
	assert.equal(toHex({ r: 255, g: 0, b: 0 }), "#ff0000");
	assert.equal(toHex({ r: 255, g: 0, b: 0, a: 1 }), "#ff0000");
	assert.equal(toHex({ r: 255, g: 0, b: 0, a: 0.5 }), "#ff000080");
	assert.equal(toHex({ r: 255, g: 0, b: 0, a: 0 }), "#ff000000");
});

test("a typed hex reads with or without its #", () => {
	assert.equal(toHex(parseTyped("D0CE2A")), "#d0ce2a");
	assert.equal(toHex(parseTyped("#d0ce2a")), "#d0ce2a");
	assert.equal(toHex(parseTyped("fff")), "#ffffff");
	assert.equal(toHex(parseTyped("ff000080")), "#ff000080");
	assert.equal(parseTyped(""), null);
	assert.equal(parseTyped("nonsense"), null);
});

test("HSV round-trips through RGB and HSL", () => {
	for (const hex of ["#d0ce2a", "#000000", "#ffffff", "#336699", "#ff0000"]) {
		assert.equal(toHex(hsvToRgb(rgbToHsv(parseColour(hex)))), hex);
	}
	const hsv = { h: 59, s: 80, v: 82 };
	const back = hslToHsv(hsvToHsl(hsv));
	for (const key of ["h", "s", "v"]) assert.ok(Math.abs(back[key] - hsv[key]) < 1e-9, key);
});
