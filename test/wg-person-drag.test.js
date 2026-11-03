import { test } from "node:test";
import assert from "node:assert/strict";
import { dots, mirror, swap } from "../components/wg-person/person-drag.js";

const arm = (side, { reach = 30, stub = 20, armpit = 20, curve = 0, angle = 0 } = {}) => ({
	[`${side}Reach`]: reach,
	[`${side}Stub`]: stub,
	[`${side}Armpit`]: armpit,
	[`${side}Curve`]: curve,
	[`${side}Angle`]: angle,
});
const base = { torsoWidth: 40, height: 100, handRadius: 0, ...arm("left"), ...arm("right"), head: "yes", headRadius: 10, headGap: 5, headOffset: 0 };
const dot = (data, key) => dots(data).find((d) => d.key === key);
const drop = (data, key, point) => dot(data, key).drag(data, point);

test("dropping any dot where it is leaves every field it sets as it was", () => {
	const people = [
		base,
		{ ...base, ...arm("left", { reach: 45, stub: 12, armpit: 50, curve: 0.6, angle: 30 }), ...arm("right", { reach: 40, stub: 8, armpit: 60, curve: -0.4, angle: -20 }) },
		{ ...base, headOffset: 7, headGap: 2, headRadius: 14 },
	];
	for (const data of people)
		for (const { key, at, drag } of dots(data))
			for (const [field, value] of Object.entries(drag(data, at))) assert.ok(Math.abs(value - data[field]) <= 0.01, `${key} moved ${field}: ${data[field]} → ${value}`);
});

test("the hand swings around the armpit: its distance sets reach, its direction angle", () => {
	assert.deepEqual(drop(base, "right-hand", { x: 50, y: -10 }), { rightReach: 30, rightAngle: 90 });
	assert.deepEqual(drop(base, "left-hand", { x: 50, y: -10 }), { leftReach: 30, leftAngle: 90 });
	assert.deepEqual(drop(base, "right-hand", { x: 130, y: 0 }), { rightReach: 60, rightAngle: 0 });
	assert.equal(drop(base, "right-hand", { x: 0, y: 200 }).rightAngle, -90);
});

test("the stub's end sets stub, the armpit its depth and the underside's middle its curve", () => {
	assert.deepEqual(drop(base, "right-stub", { x: 100, y: 35 }), { rightStub: 35 });
	assert.deepEqual(drop(base, "right-stub", { x: 100, y: -5 }), { rightStub: 0 });
	assert.deepEqual(drop(base, "left-armpit", { x: 0, y: 60 }), { leftArmpit: 60 });
	assert.deepEqual(drop(base, "left-armpit", { x: 0, y: 500 }), { leftArmpit: 100 });
	const sloped = { ...base, ...arm("right", { stub: 10, armpit: 40 }) };
	assert.deepEqual(dot(sloped, "right-curve").at, { x: 85, y: 25 });
	assert.deepEqual(drop(sloped, "right-curve", { x: 77.5, y: 17.5 }), { rightCurve: 1 });
	assert.deepEqual(drop(sloped, "right-curve", { x: 88.75, y: 28.75 }), { rightCurve: -0.5 });
	assert.deepEqual(drop(sloped, "right-curve", { x: 0, y: 0 }), { rightCurve: 1 });
});

test("the foot sets the torso's width and height; the head moves by its centre and sizes by its edge", () => {
	assert.deepEqual(drop(base, "foot", { x: 90, y: 120 }), { torsoWidth: 60, height: 120 });
	assert.deepEqual(drop(base, "head", { x: 53, y: -15 }), { headOffset: 3, headGap: 5 });
	assert.deepEqual(drop(base, "head-size", { x: 65, y: -15 }), { headRadius: 15, headGap: 0 });
	assert.equal(dots({ ...base, head: "no" }).some((d) => d.key.startsWith("head")), false);
});

test("mirror gives the other arm the same values", () => {
	assert.deepEqual(mirror({ rightReach: 30, rightAngle: 90 }), { rightReach: 30, rightAngle: 90, leftReach: 30, leftAngle: 90 });
	assert.deepEqual(mirror({ leftStub: 4 }), { leftStub: 4, rightStub: 4 });
	assert.deepEqual(mirror({ torsoWidth: 60 }), { torsoWidth: 60 });
});

test("swap trades every left field for its right one, leaving wired pairs and equal values alone", () => {
	const data = { ...base, ...arm("left", { reach: 45, stub: 12, curve: 0.5, angle: 30 }), ...arm("right", { reach: 30, stub: 20, curve: 0, angle: -10 }) };
	assert.deepEqual(swap(data), { leftReach: 30, rightReach: 45, leftStub: 20, rightStub: 12, leftCurve: 0, rightCurve: 0.5, leftAngle: -10, rightAngle: 30 });
	assert.deepEqual(swap(data, ["rightAngle", "leftStub"]), { leftReach: 30, rightReach: 45, leftCurve: 0, rightCurve: 0.5 });
	assert.deepEqual(swap(base), {});
});
