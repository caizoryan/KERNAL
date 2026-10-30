import { test } from "node:test";
import assert from "node:assert/strict";
import * as person from "../components/wg-person.js";
import * as columns from "../components/columns.js";

const base = { span: 100, torsoWidth: 40, shoulders: 30, height: 100, handRadius: 0, seed: 0, positionJitter: 0, torsoJitter: 0, shoulderJitter: 0 };

test("a person's torso stands centred between the hands", () => {
	const { d, torso } = person.transform(base);
	assert.equal(d, "M0 0L30 30L30 100L70 100L70 30L100 0Z");
	assert.deepEqual(torso, { x: 30, y: 30, width: 40, height: 70 });
});

test("both hands are rounded by an arc of handRadius, and only the hands", () => {
	const { d } = person.transform({ ...base, handRadius: 2 });
	const arcs = d.match(/A[^A-Z]+/g);
	assert.equal(arcs.length, 2);
	for (const arc of arcs) assert.match(arc, /^A2 2 0 0 [01] /);
	assert.match(d, /L30 30L30 100L70 100L70 30L/);
});

test("one seed is one variation, and a jittered torso stays between the hands", () => {
	const props = { ...base, positionJitter: 100, torsoJitter: 100, shoulderJitter: 20, seed: 7 };
	assert.equal(person.transform(props).d, person.transform(props).d);
	assert.notEqual(person.transform(props).d, person.transform({ ...props, seed: 8 }).d);
	const torso = person.layout(props);
	assert.ok(torso.x >= 0 && torso.x + torso.width <= 100 + 1e-9 && torso.y <= 100);
});

test("columns stand each wire's marks side by side, tops lined up, gap apart", () => {
	const a = [{ type: "path", d: "M0 0L100 0", x: 50, y: 20 }];
	const b = [{ type: "rect", x: 5, y: 7, width: 30, height: 10 }];
	const { marks } = columns.transform({ marks: [a, b], x: 10, y: 0, gap: 4, columnWidth: 0 });
	assert.deepEqual(marks.map(({ x, y }) => ({ x, y })), [
		{ x: -40, y: -20 },
		{ x: 109, y: -7 },
	]);
	const fixed = columns.transform({ marks: [a, b], x: 0, y: 0, gap: 0, columnWidth: 60 }).marks;
	assert.equal(fixed[1].x, 55);
});

test("columns lay out each column's box for its Handle, and its Handle hits the box around them", () => {
	const a = [{ type: "rect", x: 0, y: 0, width: 10, height: 20 }];
	const b = [{ type: "rect", x: 0, y: 0, width: 30, height: 5 }];
	const inputs = { marks: [a, b], x: 5, y: 1, gap: 4, columnWidth: 0 };
	assert.deepEqual(columns.layout(inputs).map(({ left, top, width, height }) => ({ left, top, width, height })), [
		{ left: 5, top: 1, width: 10, height: 20 },
		{ left: 19, top: 1, width: 30, height: 5 },
	]);
	const { handle } = columns.transform(inputs);
	assert.ok(handle.hit({ x: 48, y: 20 }));
	assert.ok(!handle.hit({ x: 50, y: 20 }));
});
