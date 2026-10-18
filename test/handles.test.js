import test from "node:test";
import assert from "node:assert/strict";
import { movedFields, resizedCircle, resizedRect } from "../core/handles.js";
import * as circle from "../components/circle.js";
import * as rect from "../components/rect.js";
import * as line from "../components/line.js";
import * as frame from "../components/frame.js";
import { evaluate } from "../core/evaluate.js";

test("resizing a circle's box changes only its radius, from any edge or corner", () => {
	const origin = { x: 100, y: 100, radius: 50 };
	assert.deepEqual(resizedCircle(origin, "e", 10, 99, []), { radius: 60 });
	assert.deepEqual(resizedCircle(origin, "w", 10, 99, []), { radius: 40 });
	assert.deepEqual(resizedCircle(origin, "s", 99, 20, []), { radius: 70 });
	assert.deepEqual(resizedCircle(origin, "n", 99, 20, []), { radius: 30 });
	assert.deepEqual(resizedCircle(origin, "se", 10, 20, []), { radius: 65 });
	assert.deepEqual(resizedCircle(origin, "e", -80, 0, []), { radius: 0 }, "the radius never goes negative");
});

test("a wired radius can't be resized", () => {
	assert.deepEqual(resizedCircle({ x: 1, y: 1, radius: 5 }, "e", 10, 0, ["radius"]), {});
});

test("a rect's box moves it and resizes width and height", () => {
	const o = { x: 10, y: 20, width: 100, height: 60 };
	assert.deepEqual(movedFields(o, 5, -5, [], ["x", "y"]), { x: 15, y: 15 });
	assert.deepEqual(resizedRect(o, "e", 10, 99, []), { width: 110 });
	assert.deepEqual(resizedRect(o, "w", 10, 99, []), { x: 20, width: 90 });
	assert.deepEqual(resizedRect(o, "n", 99, 10, []), { y: 30, height: 50 });
	assert.deepEqual(resizedRect(o, "se", 10, 10, []), { width: 110, height: 70 });
	assert.deepEqual(resizedRect(o, "nw", 10, 10, []), { x: 20, y: 30, width: 90, height: 50 });
	assert.deepEqual(resizedRect(o, "e", -500, 0, []), { width: 0 }, "width stops at zero");
	assert.deepEqual(resizedRect(o, "w", 500, 0, []), { x: 110, width: 0 }, "the far edge stays put");
});

test("a rect leaves wired fields alone", () => {
	const o = { x: 10, y: 20, width: 100, height: 60 };
	assert.deepEqual(movedFields(o, 5, 5, ["x"], ["x", "y"]), { y: 25 });
	assert.deepEqual(resizedRect(o, "e", 10, 0, ["width"]), {});
	assert.deepEqual(resizedRect(o, "w", 10, 0, ["x"]), {}, "the west edge needs x and width");
	assert.deepEqual(resizedRect(o, "se", 10, 10, ["height"]), { width: 110 });
});

test("a line's endpoints drag independently, each respecting wired fields", () => {
	const o = { x1: 0, y1: 0, x2: 100, y2: 100 };
	assert.deepEqual(movedFields(o, 5, 6, [], ["x1", "y1"]), { x1: 5, y1: 6 });
	assert.deepEqual(movedFields(o, 5, 6, ["y2"], ["x2", "y2"]), { x2: 105 });
});

test("rect and line offer a Handle that hits their marks", () => {
	const document = {
		nodes: {
			r: { component: "rect", data: { x: 10, y: 10, width: 40, height: 20 } },
			l: { component: "line", data: { x1: 0, y1: 0, x2: 100, y2: 0 } },
			f: { component: "frame", data: {} },
		},
		edges: {
			a: { from: { node: "r", output: "handle" }, to: { node: "f", input: "handle" } },
			b: { from: { node: "l", output: "handle" }, to: { node: "f", input: "handle" } },
		},
	};
	const { f } = evaluate(document, { rect, line, frame });
	const [r, l] = f.outputs.handles.map((h) => h.handle);
	assert.equal(r.hit({ x: 30, y: 20 }), true);
	assert.equal(r.hit({ x: 60, y: 20 }), false);
	assert.equal(l.hit({ x: 50, y: 3 }), true);
	assert.equal(l.hit({ x: 50, y: 30 }), false);
});

test("a line fed points is hit by its drawn segments, not its own endpoints", () => {
	const document = {
		nodes: {
			l: { component: "line", data: { x1: 0, y1: 0, x2: 10, y2: 0 } },
			p: { component: "points", data: {} },
			f: { component: "frame", data: {} },
		},
		edges: {
			a: { from: { node: "l", output: "handle" }, to: { node: "f", input: "handle" } },
			b: { from: { node: "p", output: "points" }, to: { node: "l", input: "points" } },
		},
	};
	const points = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }];
	const { f } = evaluate(document, { line, frame, points: { id: "points", schema: {}, inputs: {}, outputs: { points: { kind: "points" } }, transform: () => ({ points }) } });
	const [{ handle }] = f.outputs.handles;
	assert.equal(handle.hit({ x: 150, y: 102 }), true);
	assert.equal(handle.hit({ x: 198, y: 150 }), true);
	assert.equal(handle.hit({ x: 5, y: 0 }), false, "the node's own endpoints are not drawn");
});

test("a text node's Handle hits its box and stays out of the Frame's marks", async () => {
	const text = await import("../components/text.js");
	const document = {
		nodes: {
			t: { component: "text", data: { x: 10, y: 20, width: 100, height: 40 } },
			f: { component: "frame", data: {} },
		},
		edges: {
			m: { from: { node: "t", output: "marks" }, to: { node: "f", input: "marks" } },
			h: { from: { node: "t", output: "handle" }, to: { node: "f", input: "handle" } },
		},
	};
	const { f } = evaluate(document, { text, frame });
	const [{ node, handle }] = f.outputs.handles;
	assert.equal(node, "t");
	assert.equal(handle.hit({ x: 50, y: 30 }), true);
	assert.equal(handle.hit({ x: 150, y: 30 }), false);
	assert.deepEqual(f.outputs.marks.map((mark) => mark.type), ["text"]);
});
